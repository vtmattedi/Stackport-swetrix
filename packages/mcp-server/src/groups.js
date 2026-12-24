import { z } from 'zod'
import { projectId } from './schemas.js'

const groupId = z.uuid().describe('Group ID from list_groups')
const memberId = z.uuid().describe('Member ID from list_groups')
const groupName = z.string().trim().min(1).max(50)
const role = z
  .enum(['admin', 'viewer'])
  .describe('viewer can see the group’s projects; admin can also change them')
const confirm = z
  .literal(true)
  .describe('Set to true to confirm. Ask the user first.')

const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
const destructive = { readOnlyHint: false, destructiveHint: true, idempotentHint: true }

/**
 * Project groups. Reading is open to any signed-in user (they see their own
 * groups); changes are limited to administrators by the API itself.
 */
export function registerGroupTools(tool, api) {
  tool(
    'list_groups',
    'List project groups with their projects and members. Administrators see every group; other users see their own. Requires groups:read.',
    z.strictObject({}),
    async (_args, { signal }) => {
      const groups = await api.request('/v1/project-group', { signal })
      return groups.map((group) => ({
        id: group.id,
        name: group.name,
        role: group.role,
        projectIds: group.projectIds,
        members: group.members?.map(({ id, email, role }) => ({ id, email, role })),
      }))
    },
  )
  tool(
    'create_group',
    'Create an empty project group. Check list_groups first: creating the same name twice makes two groups. Administrators only. Requires groups:write.',
    z.strictObject({ name: groupName }),
    ({ name }, { signal }) =>
      api.request('/v1/project-group', { method: 'POST', body: { name }, signal }),
    write,
  )
  tool(
    'rename_group',
    'Rename a project group. Administrators only. Requires groups:write.',
    z.strictObject({ groupId, name: groupName }),
    async ({ groupId, name }, { signal }) => {
      await api.request(`/v1/project-group/${groupId}`, {
        method: 'PUT',
        body: { name },
        signal,
      })
      return { ok: true }
    },
    write,
  )
  tool(
    'delete_group',
    'Delete a project group. Its projects are kept, but members lose the access they had through it. Administrators only. Requires groups:write.',
    z.strictObject({ groupId, confirm }),
    async ({ groupId }, { signal }) => {
      await api.request(`/v1/project-group/${groupId}`, { method: 'DELETE', signal })
      return { ok: true }
    },
    destructive,
  )
  tool(
    'add_group_member',
    'Add a registered user to a group by email. They must have signed in to the app once. Administrators only. Requires groups:write.',
    z.strictObject({ groupId, email: z.email().max(254), role: role.default('viewer') }),
    ({ groupId, email, role }, { signal }) =>
      api.request(`/v1/project-group/${groupId}/members`, {
        method: 'POST',
        body: { email, role },
        signal,
      }),
    write,
  )
  tool(
    'set_group_member_role',
    'Change a group member’s role. Administrators only. Requires groups:write.',
    z.strictObject({ groupId, memberId, role }),
    async ({ groupId, memberId, role }, { signal }) => {
      await api.request(`/v1/project-group/${groupId}/members/${memberId}`, {
        method: 'PUT',
        body: { role },
        signal,
      })
      return { ok: true }
    },
    write,
  )
  tool(
    'remove_group_member',
    'Remove a member from a group; they lose the access they had through it. Administrators only. Requires groups:write.',
    z.strictObject({ groupId, memberId, confirm }),
    async ({ groupId, memberId }, { signal }) => {
      await api.request(`/v1/project-group/${groupId}/members/${memberId}`, {
        method: 'DELETE',
        signal,
      })
      return { ok: true }
    },
    destructive,
  )
  tool(
    'assign_project_to_group',
    'Put a project in a group. A project has one group, so this moves it if it was in another. Administrators only. Requires groups:write.',
    z.strictObject({ groupId, projectId }),
    async ({ groupId, projectId }, { signal }) => {
      await api.request(`/v1/project-group/${groupId}/projects/${projectId}`, {
        method: 'PUT',
        signal,
      })
      return { ok: true }
    },
    write,
  )
  tool(
    'unassign_project_from_group',
    'Take a project out of its group. Administrators only. Requires groups:write.',
    z.strictObject({ groupId, projectId }),
    async ({ groupId, projectId }, { signal }) => {
      await api.request(`/v1/project-group/${groupId}/projects/${projectId}`, {
        method: 'DELETE',
        signal,
      })
      return { ok: true }
    },
    destructive,
  )
}
