import {
  Popover,
  PopoverButton,
  PopoverPanel,
} from '@headlessui/react'
import { CaretUpDownIcon, MagnifyingGlassIcon } from '@phosphor-icons/react'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useFetcher } from 'react-router'

import type { ShellProjectsData } from '~/routes/api.shell-projects'
import { Link } from '~/ui/Link'
import { cn } from '~/utils/generic'
import { getFaviconHost, getFaviconUrl } from '~/utils/referrers'
import routes from '~/utils/routes'

const NO_GROUP = '__none__'

/** Jump to any project, listed under its group. */
const ProjectSwitcher = ({
  iconOnly = false,
  trigger,
}: {
  iconOnly?: boolean
  /** Replaces the default button label (e.g. the current project). */
  trigger?: React.ReactNode
}) => {
  const { t } = useTranslation('common')
  const fetcher = useFetcher<ShellProjectsData>()
  const [query, setQuery] = useState('')

  const sections = useMemo(() => {
    const data = fetcher.data
    if (!data) return []
    const needle = query.trim().toLowerCase()
    const names = new Map(data.groups.map((group) => [group.id, group.name]))
    const byGroup = new Map<string, ShellProjectsData['projects']>()

    data.projects
      .filter((project) => !needle || project.name.toLowerCase().includes(needle))
      .forEach((project) => {
        const key = project.groupId && names.has(project.groupId) ? project.groupId : NO_GROUP
        byGroup.set(key, [...(byGroup.get(key) || []), project])
      })

    return [...byGroup.entries()]
      .map(([key, projects]) => ({
        key,
        title: key === NO_GROUP ? null : names.get(key) || '',
        ungrouped: key === NO_GROUP,
        projects,
      }))
      .sort((a, b) => (a.title || '\uffff').localeCompare(b.title || '\uffff'))
  }, [fetcher.data, query])

  // Without a heading, ungrouped projects would read as members of the group above.
  const hasGroups = sections.some((section) => !section.ungrouped)

  return (
    <Popover className='relative w-full'>
      {({ open, close }) => (
        <SwitcherBody
          iconOnly={iconOnly}
          trigger={trigger}
          open={open}
          onOpen={() => {
            if (fetcher.state === 'idle') fetcher.load('/api/shell-projects')
          }}
        >
          <PopoverPanel
            anchor={iconOnly ? 'right start' : 'bottom start'}
            className='z-50 mt-2 w-72 rounded-md bg-white p-2 shadow-lg ring-1 ring-slate-200 focus:outline-hidden dark:bg-slate-950 dark:ring-slate-800'
          >
            <div className='relative'>
              <MagnifyingGlassIcon
                className='pointer-events-none absolute top-2.5 left-2.5 size-4 text-gray-400'
                aria-hidden='true'
              />
              <input
                autoFocus
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('shell.findProject')}
                className='w-full rounded-md border border-gray-300 bg-white py-2 pr-2 pl-8 text-sm text-gray-900 dark:border-slate-700 dark:bg-slate-900 dark:text-gray-50'
              />
            </div>
            <div className='mt-2 max-h-72 overflow-y-auto'>
              {!fetcher.data ? (
                <p className='p-2 text-sm text-gray-500'>{t('common.loading')}</p>
              ) : sections.length === 0 ? (
                <p className='p-2 text-sm text-gray-500'>{t('shell.noProjects')}</p>
              ) : (
                sections.map((section) => (
                  <div key={section.key} className='mb-1'>
                    {section.title || (hasGroups && section.ungrouped) ? (
                      <p className='px-2 pt-1 text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400'>
                        {section.title || t('dashboard.noGroup')}
                      </p>
                    ) : null}
                    {section.projects.map((project) => (
                      <Link
                        key={project.id}
                        to={routes.project.replace(':id', project.id)}
                        onClick={() => close()}
                        className='flex items-center justify-start gap-2 truncate rounded-md px-2 py-1.5 text-left text-sm text-gray-800 hover:bg-gray-100 dark:text-gray-100 dark:hover:bg-slate-900'
                      >
                        <ProjectFavicon websiteUrl={project.websiteUrl} />
                        <span className='truncate'>{project.name}</span>
                      </Link>
                    ))}
                  </div>
                ))
              )}
            </div>
          </PopoverPanel>
        </SwitcherBody>
      )}
    </Popover>
  )
}

const ProjectFavicon = ({ websiteUrl }: { websiteUrl: string | null }) => {
  const host = getFaviconHost(websiteUrl)

  return host ? (
    <img
      className='size-4 shrink-0 rounded-sm'
      src={getFaviconUrl(host)}
      loading='lazy'
      alt=''
      aria-hidden='true'
    />
  ) : (
    <span className='size-4 shrink-0' aria-hidden='true' />
  )
}

/** The trigger, which asks for the project list each time the panel opens. */
const SwitcherBody = ({
  open,
  onOpen,
  iconOnly,
  trigger,
  children,
}: {
  trigger?: React.ReactNode
  iconOnly: boolean
  open: boolean
  onOpen: () => void
  children: React.ReactNode
}) => {
  const { t } = useTranslation('common')

  useEffect(() => {
    if (open) onOpen()
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <PopoverButton
        aria-label={iconOnly ? t('shell.switchProject') : undefined}
        title={iconOnly ? t('shell.switchProject') : undefined}
        className={cn(
          'flex w-full items-center rounded-md border border-gray-200 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 focus:outline-hidden dark:border-slate-800 dark:text-gray-200 dark:hover:bg-slate-900',
          iconOnly ? 'justify-center px-0' : 'justify-between gap-1.5 px-2.5',
        )}
      >
        {trigger ? (
          <span
            className={cn(
              'flex min-w-0 flex-1',
              iconOnly ? 'justify-center' : 'justify-start text-left [&>*]:justify-start [&_h2]:text-left',
            )}
          >
            {trigger}
          </span>
        ) : iconOnly ? null : (
          <span className='truncate'>{t('shell.switchProject')}</span>
        )}
        {trigger && iconOnly ? null : <CaretUpDownIcon className='size-4 shrink-0' aria-hidden='true' />}
      </PopoverButton>
      {children}
    </>
  )
}

export default ProjectSwitcher
