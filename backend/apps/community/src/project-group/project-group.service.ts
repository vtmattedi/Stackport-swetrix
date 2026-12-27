import { Injectable } from '@nestjs/common'
import dayjs from 'dayjs'
import utc from 'dayjs/plugin/utc'

import { clickhouse } from '../common/integrations/clickhouse'
import { deleteProjectRedis } from '../project/project.service'

dayjs.extend(utc)

export type GroupRole = 'admin' | 'viewer'

export interface ProjectGroupMember {
  id: string
  userId: string
  email: string
  role: GroupRole
}

export interface ProjectGroupView {
  id: string
  name: string
  projectIds: string[]
  members: ProjectGroupMember[]
}

const now = () => dayjs.utc().format('YYYY-MM-DD HH:mm:ss')
// Mutations must finish before the next read, otherwise a reassignment
// can briefly leave a project in two groups.
const SYNC = { mutations_sync: '2' as const }

@Injectable()
export class ProjectGroupService {
  private async rows<T>(query: string, params: Record<string, unknown> = {}) {
    const { data } = await clickhouse
      .query({ query, query_params: params })
      .then((resultSet) => resultSet.json<T>())
    return data
  }

  private async command(query: string, params: Record<string, unknown>) {
    await clickhouse.command({
      query,
      query_params: params,
      clickhouse_settings: SYNC,
    })
  }

  // Cached projects carry their member list, so every change to a group has to
  // drop them, or access stays as it was until the cache expires.
  private async forgetProjects(groupId: string) {
    const projects = await this.projectIdsByGroup([groupId])
    await Promise.all((projects[groupId] || []).map(deleteProjectRedis))
  }

  /** All groups with their projects and members. */
  async listAll(): Promise<ProjectGroupView[]> {
    return this.build(
      await this.rows<{ id: string; name: string }>(
        'SELECT id, name FROM project_group ORDER BY name',
      ),
    )
  }

  /** Groups the user belongs to, with the user's role in each. */
  async listForUser(userId: string) {
    const groups = await this.rows<{ id: string; name: string; role: string }>(
      `SELECT g.id AS id, g.name AS name, gm.role AS role
       FROM project_group_member gm
       INNER JOIN project_group g ON g.id = gm.groupId
       WHERE gm.userId = {userId:FixedString(36)}
       ORDER BY g.name`,
      { userId },
    )
    const projects = await this.projectIdsByGroup(groups.map((g) => g.id))
    return groups.map((g) => ({
      id: g.id,
      name: g.name,
      role: g.role as GroupRole,
      projectIds: projects[g.id] || [],
    }))
  }

  async exists(id: string): Promise<boolean> {
    const data = await this.rows(
      'SELECT 1 FROM project_group WHERE id = {id:FixedString(36)} LIMIT 1',
      { id },
    )
    return data.length > 0
  }

  async create(id: string, name: string) {
    await clickhouse.insert({
      table: 'project_group',
      format: 'JSONEachRow',
      values: [{ id, name, created: now(), updated: now() }],
      clickhouse_settings: { async_insert: 0, wait_for_async_insert: 1 },
    })
  }

  async rename(id: string, name: string) {
    await this.command(
      `ALTER TABLE project_group UPDATE name = {name:String}, updated = {updated:String}
       WHERE id = {id:FixedString(36)}`,
      { id, name, updated: now() },
    )
  }

  async remove(id: string) {
    const params = { id }
    const projects = (await this.projectIdsByGroup([id]))[id] || []
    await this.command(
      'ALTER TABLE project_group_member DELETE WHERE groupId = {id:FixedString(36)}',
      params,
    )
    await this.command(
      'ALTER TABLE project_group_project DELETE WHERE groupId = {id:FixedString(36)}',
      params,
    )
    await this.command(
      'ALTER TABLE project_group DELETE WHERE id = {id:FixedString(36)}',
      params,
    )
    await Promise.all(projects.map(deleteProjectRedis))
  }

  async findMember(groupId: string, userId: string) {
    const data = await this.rows<{ id: string }>(
      `SELECT id FROM project_group_member
       WHERE groupId = {groupId:FixedString(36)} AND userId = {userId:FixedString(36)}
       LIMIT 1`,
      { groupId, userId },
    )
    return data[0] || null
  }

  async addMember(id: string, groupId: string, userId: string, role: GroupRole) {
    await clickhouse.insert({
      table: 'project_group_member',
      format: 'JSONEachRow',
      values: [{ id, groupId, userId, role, created: now(), updated: now() }],
      clickhouse_settings: { async_insert: 0, wait_for_async_insert: 1 },
    })
    await this.forgetProjects(groupId)
  }

  async setMemberRole(groupId: string, memberId: string, role: GroupRole) {
    await this.command(
      `ALTER TABLE project_group_member UPDATE role = {role:String}, updated = {updated:String}
       WHERE id = {memberId:FixedString(36)} AND groupId = {groupId:FixedString(36)}`,
      { groupId, memberId, role, updated: now() },
    )
    await this.forgetProjects(groupId)
  }

  async removeMember(groupId: string, memberId: string) {
    await this.command(
      `ALTER TABLE project_group_member DELETE
       WHERE id = {memberId:FixedString(36)} AND groupId = {groupId:FixedString(36)}`,
      { groupId, memberId },
    )
    await this.forgetProjects(groupId)
  }

  /** A project belongs to at most one group, so assigning moves it. */
  async assignProject(groupId: string, projectId: string) {
    await this.unassignProject(projectId)
    await clickhouse.insert({
      table: 'project_group_project',
      format: 'JSONEachRow',
      values: [{ groupId, projectId, created: now() }],
      clickhouse_settings: { async_insert: 0, wait_for_async_insert: 1 },
    })
    await deleteProjectRedis(projectId)
  }

  async unassignProject(projectId: string) {
    await this.command(
      'ALTER TABLE project_group_project DELETE WHERE projectId = {projectId:FixedString(12)}',
      { projectId },
    )
    await deleteProjectRedis(projectId)
  }

  private async projectIdsByGroup(groupIds: string[]) {
    if (!groupIds.length) return {} as Record<string, string[]>
    const data = await this.rows<{ groupId: string; projectId: string }>(
      `SELECT groupId, projectId FROM project_group_project
       WHERE groupId IN {groupIds:Array(String)}`,
      { groupIds },
    )
    return data.reduce<Record<string, string[]>>((acc, row) => {
      ;(acc[row.groupId] ||= []).push(row.projectId)
      return acc
    }, {})
  }

  private async build(groups: { id: string; name: string }[]) {
    if (!groups.length) return []
    const ids = groups.map((g) => g.id)
    const [projects, members] = await Promise.all([
      this.projectIdsByGroup(ids),
      this.rows<ProjectGroupMember & { groupId: string }>(
        `SELECT gm.id AS id, gm.groupId AS groupId, gm.userId AS userId,
                u.email AS email, gm.role AS role
         FROM project_group_member gm
         LEFT JOIN user u ON u.id = gm.userId
         WHERE gm.groupId IN {groupIds:Array(String)}
         ORDER BY u.email`,
        { groupIds: ids },
      ),
    ])
    return groups.map<ProjectGroupView>((g) => ({
      id: g.id,
      name: g.name,
      projectIds: projects[g.id] || [],
      members: members
        .filter((m) => m.groupId === g.id)
        .map(({ id, userId, email, role }) => ({ id, userId, email, role })),
    }))
  }
}
