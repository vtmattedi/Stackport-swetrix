import { useTranslation } from 'react-i18next'

interface GroupSelectorProps {
  groups: { id: string; name: string }[]
  activeGroup: string
  setActiveGroup: (group: string) => void
  isLoading: boolean
}

/** Filters the dashboard to one group, or to projects with no group. */
export const GroupSelector = ({
  groups,
  activeGroup,
  setActiveGroup,
  isLoading,
}: GroupSelectorProps) => {
  const { t } = useTranslation('common')

  return (
    <select
      value={activeGroup}
      disabled={isLoading}
      aria-label={t('dashboard.groupFilter')}
      onChange={(event) => setActiveGroup(event.target.value)}
      className='h-9 max-w-48 truncate rounded-md border border-gray-300 bg-white px-2.5 text-sm text-gray-900 dark:border-slate-700/80 dark:bg-slate-800 dark:text-gray-50'
    >
      <option value=''>{t('dashboard.allGroups')}</option>
      {groups.map((group) => (
        <option key={group.id} value={group.id}>
          {group.name}
        </option>
      ))}
      <option value='none'>{t('dashboard.noGroup')}</option>
    </select>
  )
}
