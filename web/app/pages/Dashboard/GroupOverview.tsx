import { FoldersIcon, FolderSimpleDashedIcon } from '@phosphor-icons/react'
import { useTranslation } from 'react-i18next'

import { cn } from '~/utils/generic'
import { useAuth } from '~/providers/AuthProvider'

import { GroupCardMenu } from './GroupMenus'

interface GroupOverviewProps {
  groups: { id: string; name: string; projectCount: number }[]
  onSelect: (group: string) => void
  onShowAll: () => void
}

const cardClass =
  'flex w-full items-center gap-3 rounded-lg border border-gray-200 bg-white p-4 text-left transition-colors hover:border-gray-300 hover:bg-gray-50 dark:border-slate-800/60 dark:bg-slate-900 dark:hover:border-slate-700 dark:hover:bg-slate-800/60'

/** The dashboard's first level when there is more than one group. */
export const GroupOverview = ({
  groups,
  onSelect,
  onShowAll,
}: GroupOverviewProps) => {
  const { t } = useTranslation('common')
  const { user } = useAuth()
  const sorted = [...groups].sort((a, b) => a.name.localeCompare(b.name))

  return (
    <section aria-label={t('dashboard.groupsTitle')}>
      <div className='mb-3 flex items-center justify-between gap-2'>
        <p className='text-sm text-gray-600 dark:text-gray-300'>
          {t('dashboard.pickGroup')}
        </p>
        <button
          type='button'
          onClick={onShowAll}
          className='text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400'
        >
          {t('dashboard.showAllProjects')}
        </button>
      </div>
      <div className='grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3'>
        {sorted.map((group) => (
          <div key={group.id} className='relative'>
          <button
            type='button'
            className={cn(cardClass, 'pr-12')}
            onClick={() => onSelect(group.id)}
          >
            <FoldersIcon
              className='size-8 shrink-0 text-indigo-500'
              weight='duotone'
              aria-hidden='true'
            />
            <span className='min-w-0'>
              <span className='block truncate text-base font-semibold text-gray-900 dark:text-gray-50'>
                {group.name}
              </span>
              <span className='block text-sm text-gray-500 dark:text-gray-400'>
                {t('dashboard.projectCount', { count: group.projectCount })}
              </span>
            </span>
          </button>
          {user?.isAdmin ? (
            <div className='absolute top-3 right-3'>
              <GroupCardMenu group={group} onOpen={() => onSelect(group.id)} />
            </div>
          ) : null}
          </div>
        ))}
        <button
          type='button'
          className={cardClass}
          onClick={() => onSelect('none')}
        >
          <FolderSimpleDashedIcon
            className='size-8 shrink-0 text-gray-400'
            weight='duotone'
            aria-hidden='true'
          />
          <span className='block truncate text-base font-semibold text-gray-900 dark:text-gray-50'>
            {t('dashboard.noGroup')}
          </span>
        </button>
      </div>
    </section>
  )
}
