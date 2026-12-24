import { data, type LoaderFunctionArgs } from 'react-router'

import { serverFetch } from '~/api/api.server'
import { Project } from '~/lib/models/Project'
import { ProjectGroup } from '~/lib/models/ProjectGroup'
import {
  createHeadersWithCookies,
  redirectIfNotAuthenticated,
} from '~/utils/session.server'

export interface ShellProjectsData {
  projects: {
    id: string
    name: string
    groupId: string | null
    websiteUrl: string | null
  }[]
  groups: { id: string; name: string }[]
}

/** Feeds the topbar project switcher. */
export async function loader({ request }: LoaderFunctionArgs) {
  redirectIfNotAuthenticated(request)

  const [projects, groups] = await Promise.all([
    serverFetch<{ results: Project[] }>(request, '/project?take=100&skip=0'),
    serverFetch<ProjectGroup[]>(request, 'project-group'),
  ])

  const headers = createHeadersWithCookies([
    ...projects.cookies,
    ...groups.cookies,
  ])
  headers.set('Cache-Control', 'no-store')

  return data<ShellProjectsData>(
    {
      projects: (projects.data?.results || []).map(
        ({ id, name, groupId, websiteUrl }) => ({
          id,
          name,
          groupId: groupId || null,
          websiteUrl: websiteUrl || null,
        }),
      ),
      groups: (groups.data || []).map(({ id, name }) => ({ id, name })),
    },
    { headers },
  )
}
