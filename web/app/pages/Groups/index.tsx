import _map from 'lodash/map'
import React, { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useFetcher, useLoaderData } from 'react-router'
import { toast } from 'sonner'

import type { GroupsActionData, GroupsLoaderData } from '~/routes/groups'
import Button from '~/ui/Button'
import Input from '~/ui/Input'
import { Text } from '~/ui/Text'
import type { GroupRole, ProjectGroup } from '~/lib/models/ProjectGroup'

const fieldClass =
  'rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900 dark:border-slate-700 dark:bg-slate-900 dark:text-gray-50'

/** Submits one group action and reports a failure. */
const useGroupAction = () => {
  const fetcher = useFetcher<GroupsActionData>()

  useEffect(() => {
    if (fetcher.state === 'idle' && fetcher.data?.error) {
      toast.error(fetcher.data.error)
    }
  }, [fetcher.state, fetcher.data])

  const submit = (values: Record<string, string>) =>
    fetcher.submit(values, { method: 'POST', action: '/groups' })

  return { submit, busy: fetcher.state !== 'idle' }
}

const UserPicker = ({
  onPick,
}: {
  onPick: (user: { id: string; email: string }) => void
}) => {
  const { t } = useTranslation('common')
  const fetcher = useFetcher<GroupsActionData>()
  const [query, setQuery] = useState('')
  // The query the latest response answers, so an empty result is only
  // reported for what is typed now and not for an earlier search.
  const searched = useRef('')

  useEffect(() => {
    const value = query.trim()
    if (value.length < 2) return
    const timer = setTimeout(() => {
      searched.current = value
      fetcher.submit(
        { intent: 'search-users', q: value },
        { method: 'POST', action: '/groups' },
      )
    }, 250)
    return () => clearTimeout(timer)
  }, [query]) // eslint-disable-line react-hooks/exhaustive-deps

  const value = query.trim()
  const results = value.length >= 2 ? fetcher.data?.users || [] : []
  const finished =
    value.length >= 2 &&
    fetcher.state === 'idle' &&
    fetcher.data?.intent === 'search-users' &&
    searched.current === value

  return (
    <div>
      <Input
        type='text'
        value={query}
        placeholder={t('groups.searchUsers')}
        onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
          setQuery(event.target.value)
        }
      />
      {results.length ? (
        <ul className='mt-1 max-h-40 overflow-y-auto rounded-md border border-gray-200 bg-white dark:border-slate-800 dark:bg-slate-950'>
          {_map(results, (user) => (
            <li key={user.id}>
              <button
                type='button'
                className='w-full px-3 py-2 text-left text-sm text-gray-900 hover:bg-gray-50 dark:text-gray-50 dark:hover:bg-slate-900'
                onClick={() => {
                  onPick(user)
                  setQuery('')
                }}
              >
                {user.email}
              </button>
            </li>
          ))}
        </ul>
      ) : finished ? (
        <p className='mt-1 text-sm text-gray-500 dark:text-gray-400'>
          {fetcher.data?.error || t('groups.noUsersFound')}
        </p>
      ) : null}
    </div>
  )
}

const GroupCard = ({
  group,
  projects,
  groupOfProject,
}: {
  group: ProjectGroup
  projects: GroupsLoaderData['projects']
  groupOfProject: Record<string, string>
}) => {
  const { t } = useTranslation('common')
  const { submit, busy } = useGroupAction()
  const [name, setName] = useState(group.name)
  const [newRole, setNewRole] = useState<GroupRole>('viewer')
  const projectName = (id: string) =>
    projects.find((project) => project.id === id)?.name || id
  const assignable = projects.filter(
    (project) => groupOfProject[project.id] !== group.id,
  )

  return (
    <section className='rounded-lg border border-gray-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/50'>
      <div className='flex flex-wrap items-center gap-2'>
        <input
          className={`${fieldClass} min-w-0 flex-1 font-semibold`}
          value={name}
          maxLength={50}
          aria-label={t('groups.name')}
          onChange={(event) => setName(event.target.value)}
        />
        <Button
          size='sm'
          variant='secondary'
          disabled={busy || !name.trim() || name.trim() === group.name}
          onClick={() =>
            submit({ intent: 'rename-group', groupId: group.id, name })
          }
        >
          {t('common.save')}
        </Button>
        <Button
          size='sm'
          variant='danger-outline'
          disabled={busy}
          onClick={() => {
            if (window.confirm(t('groups.confirmDelete', { name: group.name }))) {
              submit({ intent: 'delete-group', groupId: group.id })
            }
          }}
        >
          {t('common.delete')}
        </Button>
      </div>

      <div className='mt-4 grid gap-6 md:grid-cols-2'>
        <div>
          <Text as='h3' size='sm' weight='semibold'>
            {t('groups.members')}
          </Text>
          <ul className='mt-2 divide-y divide-gray-100 dark:divide-slate-800'>
            {group.members.length === 0 ? (
              <li className='py-2 text-sm text-gray-500'>
                {t('groups.noMembers')}
              </li>
            ) : null}
            {_map(group.members, (member) => (
              <li key={member.id} className='flex items-center gap-2 py-2'>
                <span className='min-w-0 flex-1 truncate text-sm text-gray-900 dark:text-gray-50'>
                  {member.email}
                </span>
                <select
                  className={fieldClass}
                  value={member.role}
                  disabled={busy}
                  aria-label={t('project.settings.role')}
                  onChange={(event) =>
                    submit({
                      intent: 'update-member',
                      groupId: group.id,
                      memberId: member.id,
                      role: event.target.value,
                    })
                  }
                >
                  <option value='viewer'>
                    {t('project.settings.roles.viewer.name')}
                  </option>
                  <option value='admin'>
                    {t('project.settings.roles.admin.name')}
                  </option>
                </select>
                <Button
                  size='xs'
                  variant='ghost'
                  disabled={busy}
                  onClick={() =>
                    submit({
                      intent: 'remove-member',
                      groupId: group.id,
                      memberId: member.id,
                    })
                  }
                >
                  {t('common.remove')}
                </Button>
              </li>
            ))}
          </ul>
          <div className='mt-3 flex items-start gap-2'>
            <div className='min-w-0 flex-1'>
              <UserPicker
                onPick={(user) =>
                  submit({
                    intent: 'add-member',
                    groupId: group.id,
                    userId: user.id,
                    role: newRole,
                  })
                }
              />
            </div>
            <select
              className={`${fieldClass} mt-0.5`}
              value={newRole}
              aria-label={t('project.settings.role')}
              onChange={(event) => setNewRole(event.target.value as GroupRole)}
            >
              <option value='viewer'>
                {t('project.settings.roles.viewer.name')}
              </option>
              <option value='admin'>
                {t('project.settings.roles.admin.name')}
              </option>
            </select>
          </div>
        </div>

        <div>
          <Text as='h3' size='sm' weight='semibold'>
            {t('groups.projects')}
          </Text>
          <ul className='mt-2 divide-y divide-gray-100 dark:divide-slate-800'>
            {group.projectIds.length === 0 ? (
              <li className='py-2 text-sm text-gray-500'>
                {t('groups.noProjects')}
              </li>
            ) : null}
            {_map(group.projectIds, (id) => (
              <li key={id} className='flex items-center gap-2 py-2'>
                <span className='min-w-0 flex-1 truncate text-sm text-gray-900 dark:text-gray-50'>
                  {projectName(id)}
                </span>
                <Button
                  size='xs'
                  variant='ghost'
                  disabled={busy}
                  onClick={() =>
                    submit({
                      intent: 'unassign-project',
                      groupId: group.id,
                      projectId: id,
                    })
                  }
                >
                  {t('common.remove')}
                </Button>
              </li>
            ))}
          </ul>
          {assignable.length ? (
            <select
              className={`${fieldClass} mt-3 w-full`}
              value=''
              disabled={busy}
              aria-label={t('groups.addProject')}
              onChange={(event) => {
                if (event.target.value) {
                  submit({
                    intent: 'assign-project',
                    groupId: group.id,
                    projectId: event.target.value,
                  })
                }
              }}
            >
              <option value=''>{t('groups.addProject')}</option>
              {_map(assignable, (project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                  {groupOfProject[project.id] ? ` (${t('groups.moveHint')})` : ''}
                </option>
              ))}
            </select>
          ) : null}
        </div>
      </div>
    </section>
  )
}

const Groups = () => {
  const { t } = useTranslation('common')
  const { groups, projects } = useLoaderData<GroupsLoaderData>()
  const { submit, busy } = useGroupAction()
  const [name, setName] = useState('')

  const groupOfProject: Record<string, string> = {}
  groups.forEach((group) =>
    group.projectIds.forEach((id) => {
      groupOfProject[id] = group.id
    }),
  )

  return (
    <div className='min-h-min-footer bg-gray-50 dark:bg-slate-950'>
      <div className='mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:px-8'>
        <Text as='h1' size='3xl' weight='bold' tracking='tight'>
          {t('groups.title')}
        </Text>
        <Text as='p' colour='secondary' className='mt-1 max-w-prose'>
          {t('groups.description')}
        </Text>

        <form
          className='mt-6 flex max-w-md items-end gap-2'
          onSubmit={(event) => {
            event.preventDefault()
            if (!name.trim()) return
            submit({ intent: 'create-group', name: name.trim() })
            setName('')
          }}
        >
          <div className='flex-1'>
            <Input
              type='text'
              value={name}
              maxLength={50}
              placeholder={t('groups.newGroupName')}
              onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                setName(event.target.value)
              }
            />
          </div>
          <Button type='submit' disabled={busy || !name.trim()}>
            {t('groups.create')}
          </Button>
        </form>

        <div className='mt-6 space-y-4'>
          {groups.length === 0 ? (
            <Text as='p' colour='secondary'>
              {t('groups.empty')}
            </Text>
          ) : null}
          {_map(groups, (group) => (
            <GroupCard
              key={`${group.id}:${group.name}`}
              group={group}
              projects={projects}
              groupOfProject={groupOfProject}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

export default Groups
