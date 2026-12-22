import { useTranslation } from 'react-i18next'
import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
  MetaFunction,
} from 'react-router'
import { data, redirect } from 'react-router'
import type { SitemapFunction } from 'remix-sitemap'

import { serverFetch } from '~/api/api.server'
import { getOgImageUrl } from '~/lib/constants'
import { Project } from '~/lib/models/Project'
import { ProjectGroup } from '~/lib/models/ProjectGroup'
import Groups from '~/pages/Groups'
import { getDescription, getPreviewImage, getTitle } from '~/utils/seo'
import {
  redirectIfNotAuthenticated,
  createHeadersWithCookies,
} from '~/utils/session.server'

export const meta: MetaFunction = () => {
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const { t } = useTranslation('common')

  return [
    ...getTitle(t('groups.title')),
    ...getDescription(t('description.default')),
    ...getPreviewImage(
      getOgImageUrl(t('groups.title'), t('description.default')),
    ),
  ]
}

export const sitemap: SitemapFunction = () => ({
  exclude: true,
})

export interface GroupsLoaderData {
  groups: ProjectGroup[]
  projects: Pick<Project, 'id' | 'name'>[]
}

export interface GroupsActionData {
  intent?: string
  success?: boolean
  error?: string
  users?: { id: string; email: string }[]
}

export async function loader({ request }: LoaderFunctionArgs) {
  redirectIfNotAuthenticated(request)

  const groupsResult = await serverFetch<ProjectGroup[]>(
    request,
    'project-group',
  )

  if (groupsResult.error) {
    return redirect('/dashboard')
  }

  // Administrators own every project, so the first page of their own list is
  // the pool they can assign from.
  const projectsResult = await serverFetch<{ results: Project[] }>(
    request,
    '/project?take=100&skip=0',
  )

  return data<GroupsLoaderData>(
    {
      groups: groupsResult.data || [],
      projects: (projectsResult.data?.results || []).map(({ id, name }) => ({
        id,
        name,
      })),
    },
    {
      headers: createHeadersWithCookies([
        ...groupsResult.cookies,
        ...projectsResult.cookies,
      ]),
    },
  )
}

type Call = { path: string; method: 'POST' | 'PUT' | 'DELETE'; body?: Record<string, unknown> }

const callFor = (intent: string, form: FormData): Call | null => {
  const get = (key: string) => form.get(key)?.toString() || ''

  switch (intent) {
    case 'create-group':
      return { path: 'project-group', method: 'POST', body: { name: get('name') } }
    case 'rename-group':
      return {
        path: `project-group/${get('groupId')}`,
        method: 'PUT',
        body: { name: get('name') },
      }
    case 'delete-group':
      return { path: `project-group/${get('groupId')}`, method: 'DELETE' }
    case 'add-member':
      return {
        path: `project-group/${get('groupId')}/members`,
        method: 'POST',
        body: { userId: get('userId'), role: get('role') },
      }
    case 'update-member':
      return {
        path: `project-group/${get('groupId')}/members/${get('memberId')}`,
        method: 'PUT',
        body: { role: get('role') },
      }
    case 'remove-member':
      return {
        path: `project-group/${get('groupId')}/members/${get('memberId')}`,
        method: 'DELETE',
      }
    case 'assign-project':
      return {
        path: `project-group/${get('groupId')}/projects/${get('projectId')}`,
        method: 'PUT',
      }
    case 'unassign-project':
      return {
        path: `project-group/${get('groupId')}/projects/${get('projectId')}`,
        method: 'DELETE',
      }
    default:
      return null
  }
}

export async function action({ request }: ActionFunctionArgs) {
  redirectIfNotAuthenticated(request)

  const formData = await request.formData()
  const intent = formData.get('intent')?.toString() || ''

  if (intent === 'search-users') {
    const result = await serverFetch<{ id: string; email: string }[]>(
      request,
      `user/search?q=${encodeURIComponent(formData.get('q')?.toString() || '')}`,
    )
    return data<GroupsActionData>(
      {
        intent,
        success: !result.error,
        error: result.error ? String(result.error) : undefined,
        users: result.data || [],
      },
      { headers: createHeadersWithCookies(result.cookies) },
    )
  }

  const call = callFor(intent, formData)

  if (!call) {
    return data<GroupsActionData>(
      { intent, error: 'Unknown action' },
      { status: 400 },
    )
  }

  const result = await serverFetch(request, call.path, {
    method: call.method,
    body: call.body,
  })

  if (result.error) {
    return data<GroupsActionData>(
      { intent, error: String(result.error) },
      { status: 400, headers: createHeadersWithCookies(result.cookies) },
    )
  }

  return data<GroupsActionData>(
    { intent, success: true },
    { headers: createHeadersWithCookies(result.cookies) },
  )
}

export default function GroupsPage() {
  return <Groups />
}
