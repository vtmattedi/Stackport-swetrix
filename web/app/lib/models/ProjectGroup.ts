export type GroupRole = 'admin' | 'viewer'

export interface ProjectGroupMember {
  id: string
  userId: string
  email: string
  role: GroupRole
}

export interface ProjectGroup {
  id: string
  name: string
  projectIds: string[]
  members: ProjectGroupMember[]
}

/** What a non-administrator sees: only their own groups, read-only. */
export interface MemberGroup {
  id: string
  name: string
  role: GroupRole
  projectIds: string[]
}
