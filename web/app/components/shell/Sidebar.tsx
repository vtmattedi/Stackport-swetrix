import {
  BuildingsIcon,
  SidebarIcon,
  SidebarSimpleIcon,
  SquaresFourIcon,
  UsersThreeIcon,
  XIcon,
  type Icon,
} from '@phosphor-icons/react'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'

import { isSelfhosted, stripLangFromPath } from '~/lib/constants'
import { useAuth } from '~/providers/AuthProvider'
import { Link } from '~/ui/Link'
import MattediWorksMark from '~/ui/icons/MattediWorksMark'
import SwetrixLogo from '~/ui/icons/SwetrixLogo'
import Tooltip from '~/ui/Tooltip'
import { cn } from '~/utils/generic'
import routes from '~/utils/routes'

import ProjectSwitcher from './ProjectSwitcher'
import { useShell } from './ShellContext'

const itemClass = (active: boolean, iconOnly: boolean) =>
  cn(
    'group flex w-full items-center rounded-md px-2.5 py-2 text-sm font-medium transition-colors',
    iconOnly ? 'justify-center' : 'gap-2.5',
    active
      ? 'bg-gray-100 text-gray-900 dark:bg-slate-900 dark:text-gray-50'
      : 'text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-slate-900/60',
  )

const NavItem = ({
  to,
  icon: ItemIcon,
  label,
  active,
  iconOnly,
  onNavigate,
}: {
  to: string
  icon: Icon
  label: string
  active: boolean
  iconOnly: boolean
  onNavigate: () => void
}) => {
  const link = (
    <Link
      to={to}
      onClick={onNavigate}
      className={itemClass(active, iconOnly)}
      aria-current={active ? 'page' : undefined}
      aria-label={iconOnly ? label : undefined}
    >
      <ItemIcon
        className='size-5 shrink-0'
        weight={active ? 'fill' : 'duotone'}
        aria-hidden='true'
      />
      {iconOnly ? null : <span className='truncate'>{label}</span>}
    </Link>
  )

  return iconOnly ? (
    <Tooltip text={label} tooltipNode={link} disableHoverableContent />
  ) : (
    link
  )
}

const Sidebar = () => {
  const { t } = useTranslation('common')
  const { user } = useAuth()
  const shell = useShell()
  const { pathname: rawPathname } = useLocation()
  const pathname = stripLangFromPath(rawPathname)

  // The drawer should not stay open after navigating.
  useEffect(() => {
    shell?.closeMobile()
  }, [pathname]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!shell) return null
  const { iconOnly, mobileOpen, closeMobile, toggleCollapsed, setProjectSlot } =
    shell

  const dashboardActive =
    pathname === routes.dashboard || pathname.startsWith('/projects/')

  return (
    <>
      {mobileOpen ? (
        <div
          className='animate-fade-in fixed inset-0 z-40 bg-black/50 md:hidden'
          onClick={closeMobile}
          aria-hidden='true'
        />
      ) : null}

      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-gray-200 bg-white transition-transform duration-200 dark:border-slate-800/60 dark:bg-slate-950',
          'md:sticky md:top-0 md:z-30 md:h-svh md:shrink-0 md:translate-x-0',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
          iconOnly ? 'md:w-14' : 'md:w-60',
        )}
      >
        <div className='flex h-[var(--header-height)] shrink-0 items-center justify-between px-3'>
          <Link
            to={routes.dashboard}
            className='flex min-w-0 items-center'
            aria-label={t('shell.home')}
          >
            {iconOnly ? (
              <MattediWorksMark className='size-7 text-slate-900 dark:text-white' />
            ) : (
              <SwetrixLogo withOperator />
            )}
          </Link>
          {mobileOpen ? (
            <button
              type='button'
              onClick={closeMobile}
              className='ml-2 rounded-md p-1.5 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-slate-900'
              aria-label={t('common.close')}
            >
              <XIcon className='size-5' />
            </button>
          ) : null}
        </div>

        {user ? (
          <div className='px-2 pt-2'>
            <ProjectSwitcher iconOnly={iconOnly} />
          </div>
        ) : null}

        <nav className='flex flex-col gap-0.5 px-2 pt-2'>
          {user ? (
            <NavItem
              to={routes.dashboard}
              icon={SquaresFourIcon}
              label={t('shell.dashboard')}
              active={dashboardActive && !pathname.startsWith('/projects/')}
              iconOnly={iconOnly}
              onNavigate={closeMobile}
            />
          ) : null}
          {isSelfhosted && user?.isAdmin ? (
            <NavItem
              to={routes.groups}
              icon={UsersThreeIcon}
              label={t('groups.link')}
              active={pathname === routes.groups}
              iconOnly={iconOnly}
              onNavigate={closeMobile}
            />
          ) : null}
          {!isSelfhosted && user ? (
            <NavItem
              to={routes.organisations}
              icon={BuildingsIcon}
              label={t('organisations.organisations')}
              active={pathname.startsWith(routes.organisations)}
              iconOnly={iconOnly}
              onNavigate={closeMobile}
            />
          ) : null}
        </nav>

        {/* A project page renders its own navigation here. */}
        <div
          ref={setProjectSlot}
          className='mt-2 flex min-h-0 flex-1 flex-col overflow-y-auto'
        />

        <div className='flex shrink-0 flex-col gap-0.5 px-2 py-2'>
          {mobileOpen ? null : (
            <button
              type='button'
              onClick={toggleCollapsed}
              className={itemClass(false, iconOnly)}
              aria-label={iconOnly ? t('common.expand') : t('common.collapse')}
            >
              {iconOnly ? (
                <SidebarIcon
                  className='size-5 shrink-0'
                  weight='duotone'
                  aria-hidden='true'
                />
              ) : (
                <>
                  <SidebarSimpleIcon
                    className='size-5 shrink-0'
                    weight='duotone'
                    aria-hidden='true'
                  />
                  <span className='truncate'>{t('common.collapse')}</span>
                </>
              )}
            </button>
          )}
        </div>
      </aside>
    </>
  )
}

export default Sidebar
