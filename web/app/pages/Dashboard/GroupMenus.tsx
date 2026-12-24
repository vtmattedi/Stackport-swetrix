import { Menu, MenuButton, MenuItem, MenuItems } from '@headlessui/react'
import { CheckIcon, DotsThreeIcon, FoldersIcon } from '@phosphor-icons/react'
import { useTranslation } from 'react-i18next'
import { useFetcher } from 'react-router'

import { cn } from '~/utils/generic'

type GroupRef = { id: string; name: string }

const triggerClass =
  'rounded-md border border-transparent p-1.5 text-gray-700 transition-colors hover:border-gray-300 hover:bg-gray-50 dark:text-slate-300 dark:hover:border-slate-700/80 dark:hover:bg-slate-900'
const panelClass =
  'z-50 w-56 rounded-md bg-white p-1 shadow-lg ring-1 ring-slate-200 focus:outline-hidden dark:bg-slate-950 dark:ring-slate-800'
const itemClass =
  'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm text-gray-800 data-focus:bg-gray-100 dark:text-gray-100 dark:data-focus:bg-slate-900'

/** Group changes go to the Groups route, which owns those actions. */
const useGroupActions = () => {
  const fetcher = useFetcher()

  const submit = (data: Record<string, string>) =>
    fetcher.submit(data, { method: 'post', action: '/groups' })

  return { submit, busy: fetcher.state !== 'idle' }
}

/** Quick actions for a group card on the dashboard. */
export const GroupCardMenu = ({
  group,
  onOpen,
}: {
  group: GroupRef
  onOpen: () => void
}) => {
  const { t } = useTranslation('common')
  const { submit, busy } = useGroupActions()

  return (
    <Menu>
      <MenuButton
        className={triggerClass}
        aria-label={t('dashboard.groupActions', { name: group.name })}
        disabled={busy}
      >
        <DotsThreeIcon className='size-5' weight='bold' />
      </MenuButton>
      <MenuItems anchor='bottom end' className={panelClass}>
        <MenuItem>
          <button type='button' className={itemClass} onClick={onOpen}>
            {t('dashboard.openGroup')}
          </button>
        </MenuItem>
        <MenuItem>
          <button
            type='button'
            className={itemClass}
            onClick={() => {
              const name = window.prompt(t('groups.name'), group.name)?.trim()
              if (name && name !== group.name) {
                submit({ intent: 'rename-group', groupId: group.id, name })
              }
            }}
          >
            {t('groups.rename')}
          </button>
        </MenuItem>
        <MenuItem>
          <a href='/groups' className={itemClass}>
            {t('dashboard.manageGroups')}
          </a>
        </MenuItem>
        <MenuItem>
          <button
            type='button'
            className={cn(itemClass, 'text-red-600 dark:text-red-400')}
            onClick={() => {
              if (window.confirm(t('groups.confirmDelete', { name: group.name }))) {
                submit({ intent: 'delete-group', groupId: group.id })
              }
            }}
          >
            {t('common.delete')}
          </button>
        </MenuItem>
      </MenuItems>
    </Menu>
  )
}

/** "Move to group" for a project card. */
export const ProjectGroupMenu = ({
  projectId,
  groups,
  currentGroupId,
}: {
  projectId: string
  groups: GroupRef[]
  currentGroupId?: string | null
}) => {
  const { t } = useTranslation('common')
  const { submit, busy } = useGroupActions()

  // The card is a link; keep clicks (also those bubbling out of the portal) from navigating.
  const stop = (event: React.MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
  }

  return (
    <Menu>
      <MenuButton
        className={triggerClass}
        onClick={stop}
        disabled={busy}
        aria-label={t('dashboard.moveToGroup')}
        title={t('dashboard.moveToGroup')}
      >
        <FoldersIcon className='size-5' />
      </MenuButton>
      <MenuItems anchor='bottom end' className={panelClass} onClick={stop}>
        <p className='px-2 py-1 text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400'>
          {t('dashboard.moveToGroup')}
        </p>
        {groups.map((group) => (
          <MenuItem key={group.id}>
            <button
              type='button'
              className={itemClass}
              disabled={group.id === currentGroupId}
              onClick={() =>
                submit({ intent: 'assign-project', groupId: group.id, projectId })
              }
            >
              <span className='min-w-0 flex-1 truncate'>{group.name}</span>
              {group.id === currentGroupId ? (
                <CheckIcon className='size-4 shrink-0' />
              ) : null}
            </button>
          </MenuItem>
        ))}
        {currentGroupId ? (
          <MenuItem>
            <button
              type='button'
              className={itemClass}
              onClick={() =>
                submit({
                  intent: 'unassign-project',
                  groupId: currentGroupId,
                  projectId,
                })
              }
            >
              {t('dashboard.noGroup')}
            </button>
          </MenuItem>
        ) : null}
      </MenuItems>
    </Menu>
  )
}
