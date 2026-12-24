import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Put,
} from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { randomUUID } from 'crypto'

import { isAdminUser } from '../common/admin'
import { isValidPID } from '../common/constants'
import { getProjectClickhouse } from '../common/utils'
import { ApiKeyAccess } from '../api-key/api-key-access.decorator'
import { Auth } from '../auth/decorators'
import { CurrentUserId } from '../auth/decorators/current-user-id.decorator'
import { UserService } from '../user/user.service'
import { GroupRole, ProjectGroupService } from './project-group.service'

const ROLES: GroupRole[] = ['admin', 'viewer']
const MAX_NAME_LENGTH = 50

const cleanName = (value: unknown): string => {
  const name = typeof value === 'string' ? value.trim() : ''
  if (!name || name.length > MAX_NAME_LENGTH) {
    throw new BadRequestException(
      `Group name must be 1-${MAX_NAME_LENGTH} characters`,
    )
  }
  return name
}

const cleanRole = (value: unknown): GroupRole => {
  if (!ROLES.includes(value as GroupRole)) {
    throw new BadRequestException('Role must be admin or viewer')
  }
  return value as GroupRole
}

const cleanId = (value: string): string => {
  if (!/^[0-9a-f-]{36}$/i.test(value)) {
    throw new BadRequestException('Invalid ID')
  }
  return value
}

@ApiTags('Project groups')
@Controller(['project-group', 'v1/project-group'])
@Auth(true)
@ApiBearerAuth()
export class ProjectGroupController {
  constructor(
    private readonly groups: ProjectGroupService,
    private readonly userService: UserService,
  ) {}

  private async requireAdmin(userId: string) {
    if (!(await isAdminUser(userId))) {
      throw new ForbiddenException('Only administrators can manage groups')
    }
  }

  private async requireGroup(id: string) {
    cleanId(id)
    if (!(await this.groups.exists(id))) {
      throw new NotFoundException('Group not found')
    }
  }

  /** Administrators see every group; everyone else sees their own. */
  @Get('/')
  @ApiKeyAccess('groups:read', 'account')
  async list(@CurrentUserId() userId: string) {
    if (await isAdminUser(userId)) return this.groups.listAll()
    return this.groups.listForUser(userId)
  }

  @Post('/')
  @ApiKeyAccess('groups:write', 'account')
  async create(@CurrentUserId() userId: string, @Body('name') name: string) {
    await this.requireAdmin(userId)
    const id = randomUUID()
    await this.groups.create(id, cleanName(name))
    return { id }
  }

  @Put('/:id')
  @ApiKeyAccess('groups:write', 'account')
  @HttpCode(204)
  async rename(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body('name') name: string,
  ) {
    await this.requireAdmin(userId)
    await this.requireGroup(id)
    await this.groups.rename(id, cleanName(name))
  }

  @Delete('/:id')
  @ApiKeyAccess('groups:write', 'account')
  @HttpCode(204)
  async remove(@CurrentUserId() userId: string, @Param('id') id: string) {
    await this.requireAdmin(userId)
    await this.requireGroup(id)
    await this.groups.remove(id)
  }

  @Post('/:id/members')
  @ApiKeyAccess('groups:write', 'account')
  async addMember(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body() body: { userId?: string; email?: string; role: GroupRole },
  ) {
    await this.requireAdmin(userId)
    await this.requireGroup(id)
    const role = cleanRole(body?.role)
    const user = body?.email
      ? await this.userService.findOne({
          email: String(body.email).trim().toLowerCase(),
        })
      : await this.userService.findOne({ id: cleanId(body?.userId) })
    if (!user?.id) throw new BadRequestException('The selected user is not registered')
    if (await this.groups.findMember(id, user.id)) {
      throw new BadRequestException('The user is already in this group')
    }
    const memberId = randomUUID()
    await this.groups.addMember(memberId, id, user.id, role)
    return { id: memberId }
  }

  @Put('/:id/members/:memberId')
  @ApiKeyAccess('groups:write', 'account')
  @HttpCode(204)
  async updateMember(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Param('memberId') memberId: string,
    @Body('role') role: GroupRole,
  ) {
    await this.requireAdmin(userId)
    await this.requireGroup(id)
    await this.groups.setMemberRole(id, cleanId(memberId), cleanRole(role))
  }

  @Delete('/:id/members/:memberId')
  @ApiKeyAccess('groups:write', 'account')
  @HttpCode(204)
  async removeMember(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Param('memberId') memberId: string,
  ) {
    await this.requireAdmin(userId)
    await this.requireGroup(id)
    await this.groups.removeMember(id, cleanId(memberId))
  }

  /** Moves the project into this group (a project has one group). */
  @Put('/:id/projects/:pid')
  @ApiKeyAccess('groups:write', 'account')
  @HttpCode(204)
  async assignProject(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Param('pid') pid: string,
  ) {
    await this.requireAdmin(userId)
    await this.requireGroup(id)
    if (!isValidPID(pid) || !(await getProjectClickhouse(pid))) {
      throw new NotFoundException('Project not found')
    }
    await this.groups.assignProject(id, pid)
  }

  @Delete('/:id/projects/:pid')
  @ApiKeyAccess('groups:write', 'account')
  @HttpCode(204)
  async unassignProject(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Param('pid') pid: string,
  ) {
    await this.requireAdmin(userId)
    await this.requireGroup(id)
    if (!isValidPID(pid)) throw new BadRequestException('Invalid project ID')
    await this.groups.unassignProject(pid)
  }
}
