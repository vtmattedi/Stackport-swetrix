import { Menu, MenuButton, MenuItem, MenuItems } from '@headlessui/react'
import {
  CaretDownIcon,
  CaretRightIcon,
  GearIcon,
  InfoIcon,
  ListIcon,
  MoonIcon,
  SignInIcon,
  SignOutIcon,
  SunIcon,
  UserCircleIcon,
} from '@phosphor-icons/react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'

import { changeLanguage } from '~/i18n'
import {
  isSelfhosted,
  languageFlag,
  languages,
  stripLangFromPath,
  whitelist,
} from '~/lib/constants'
import { useAuth } from '~/providers/AuthProvider'
import { useTheme } from '~/providers/ThemeProvider'
import Flag from '~/ui/Flag'
import { Link } from '~/ui/Link'
import { cn } from '~/utils/generic'
import routes from '~/utils/routes'

import ProjectSwitcher from './ProjectSwitcher'
import { useShell } from './ShellContext'

const iconButton =
  'flex size-9 items-center justify-center rounded-md text-gray-600 transition-colors hover:bg-gray-100 focus:outline-hidden dark:text-gray-300 dark:hover:bg-slate-900'

const menuItem =
  'flex w-full items-center gap-2 rounded-md p-2 text-left text-sm text-gray-700 transition-colors hover:bg-gray-100 dark:text-gray-50 dark:hover:bg-slate-900'

const menuPanel =
  'absolute right-0 z-50 mt-2 min-w-48 origin-top-right rounded-md bg-white p-1 shadow-lg ring-1 ring-slate-200 transition duration-150 ease-out focus:outline-hidden data-closed:scale-95 data-closed:opacity-0 dark:bg-slate-950 dark:ring-slate-800'

/** Where you are, as one or two labels. */
const useCrumbs = () => {
  const { t } = useTranslation('common')
  const { pathname: raw } = useLocation()
  const pathname = stripLangFromPath(raw)

  if (pathname === routes.dashboard) return [t('shell.dashboard')]
  if (pathname === routes.groups) return [t('groups.title')]
  if (pathname === routes.user_settings) return [t('common.accountSettings')]
  if (pathname === routes.about) return [t('about.title')]
  if (pathname === routes.billing) return [t('common.billing')]
  if (pathname.startsWith(routes.organisations)) {
    return [t('organisations.organisations')]
  }
  if (pathname.startsWith('/projects/settings/')) {
    return [t('shell.dashboard'), t('common.settings')]
  }
  if (pathname.startsWith('/projects/')) return [t('shell.dashboard')]
  return []
}

export const LanguageMenu = () => {
  const {
    i18n: { language },
  } = useTranslation('common')

  return (
    <Menu as='div' className='relative'>
      <MenuButton className={cn(iconButton, 'w-auto gap-1.5 px-2')}>
        <Flag
          className='rounded-xs'
          country={languageFlag[language]}
          size={20}
          alt={languages[language]}
        />
        <CaretDownIcon className='size-3.5' aria-hidden='true' />
      </MenuButton>
      <MenuItems transition modal={false} className={menuPanel}>
        {whitelist.map((lng) => (
          <MenuItem key={lng}>
            <button
              type='button'
              className={menuItem}
              onClick={() => changeLanguage(lng)}
            >
              <Flag
                className='rounded-xs'
                country={languageFlag[lng]}
                size={20}
                alt=''
                aria-hidden='true'
              />
              {languages[lng]}
            </button>
          </MenuItem>
        ))}
      </MenuItems>
    </Menu>
  )
}

export const ThemeToggle = () => {
  const { t } = useTranslation('common')
  const { theme, setTheme } = useTheme()

  return (
    <button
      type='button'
      onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
      className={iconButton}
      aria-label={theme === 'dark' ? t('header.light') : t('header.dark')}
    >
      {theme === 'dark' ? (
        <SunIcon className='size-5' aria-hidden='true' />
      ) : (
        <MoonIcon className='size-5' aria-hidden='true' />
      )}
    </button>
  )
}

const AccountMenu = () => {
  const { t } = useTranslation('common')
  const { user, logout } = useAuth()

  return (
    <Menu as='div' className='relative'>
      <MenuButton className={iconButton} aria-label={t('common.account')}>
        <UserCircleIcon className='size-6' weight='duotone' aria-hidden='true' />
      </MenuButton>
      <MenuItems transition modal={false} className={cn(menuPanel, 'w-60')}>
        <p className='truncate p-2' role='none'>
          <span className='block text-xs text-gray-500 dark:text-gray-300'>
            {t('header.signedInAs')}
          </span>
          <span className='mt-0.5 block truncate text-sm font-semibold text-gray-700 dark:text-gray-50'>
            {user?.email}
          </span>
        </p>
        <div className='my-0.5 border-b border-gray-200 dark:border-slate-700/50' />
        <MenuItem>
          <Link to={routes.user_settings} className={menuItem}>
            <GearIcon className='size-4' aria-hidden='true' />
            {t('common.accountSettings')}
          </Link>
        </MenuItem>
        {!isSelfhosted ? (
          <MenuItem>
            <Link to={routes.billing} className={menuItem}>
              {t('common.billing')}
            </Link>
          </MenuItem>
        ) : null}
        <MenuItem>
          <Link to={routes.about} className={menuItem}>
            <InfoIcon className='size-4' aria-hidden='true' />
            {t('about.link')}
          </Link>
        </MenuItem>
        <div className='my-0.5 border-b border-gray-200 dark:border-slate-700/50' />
        <MenuItem>
          <button type='button' className={menuItem} onClick={() => logout()}>
            <SignOutIcon className='size-4' aria-hidden='true' />
            {t('common.logout')}
          </button>
        </MenuItem>
      </MenuItems>
    </Menu>
  )
}

const Topbar = () => {
  const { t } = useTranslation('common')
  const { user } = useAuth()
  const shell = useShell()
  const pathCrumbs = useCrumbs()
  const crumbs = shell?.crumbs ?? pathCrumbs

  return (
    <header className='sticky top-0 z-30 flex h-[var(--header-height)] shrink-0 items-center gap-3 border-b border-gray-200 bg-white/90 px-3 backdrop-blur sm:px-5 dark:border-slate-800/60 dark:bg-slate-950/90'>
      <button
        type='button'
        onClick={() => shell?.openMobile()}
        className={cn(iconButton, 'md:hidden')}
        aria-label={t('common.openMenu')}
      >
        <ListIcon className='size-5' />
      </button>

      <nav aria-label={t('shell.breadcrumb')} className='min-w-0'>
        <ol className='flex items-center gap-1.5 text-sm'>
          {crumbs.map((crumb, index) => (
            <li key={crumb} className='flex min-w-0 items-center gap-1.5'>
              {index > 0 ? (
                <CaretRightIcon className='size-3.5 text-gray-400' aria-hidden='true' />
              ) : null}
              <span
                className={cn(
                  'truncate',
                  index === crumbs.length - 1
                    ? 'font-semibold text-gray-900 dark:text-gray-50'
                    : 'text-gray-500 dark:text-gray-400',
                )}
              >
                {crumb}
              </span>
            </li>
          ))}
        </ol>
      </nav>

      <div className='ml-auto flex items-center gap-1.5'>
        {user ? <ProjectSwitcher /> : null}
        <ThemeToggle />
        <LanguageMenu />
        {user ? (
          <AccountMenu />
        ) : (
          <Link
            to={routes.signin}
            className='flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-slate-900'
          >
            <SignInIcon className='size-4' aria-hidden='true' />
            {t('titles.signin')}
          </Link>
        )}
      </div>
    </header>
  )
}

export default Topbar
