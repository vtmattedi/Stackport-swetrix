import { useTranslation } from 'react-i18next'
import { Outlet } from 'react-router'

import MwDeploymentNotice from '~/components/MwDeploymentNotice'
import { isMwIdentityOnly, isSelfhosted } from '~/lib/constants'
import { Link } from '~/ui/Link'
import SwetrixLogo from '~/ui/icons/SwetrixLogo'
import routes from '~/utils/routes'

import { LanguageMenu, ThemeToggle } from './Topbar'

interface LegalLink {
  key: string
  href: string
  internal: boolean
}

const legalLinks: LegalLink[] = isSelfhosted
  ? [
      { key: 'contact', href: `https://swetrix.com${routes.contact}`, internal: false },
      { key: 'imprint', href: `https://swetrix.com${routes.imprint}`, internal: false },
    ]
  : [
      { key: 'privacy', href: routes.privacy, internal: true },
      { key: 'terms', href: routes.terms, internal: true },
      { key: 'cookie', href: routes.cookiePolicy, internal: true },
      { key: 'dpa', href: routes.dpa, internal: true },
      { key: 'security', href: routes.security, internal: true },
      { key: 'imprint', href: routes.imprint, internal: true },
    ]

const linkClass =
  'text-sm text-gray-600 transition-colors hover:text-gray-900 dark:text-gray-300 dark:hover:text-white'

/**
 * Signed-out pages: a bare header and a footer with only the legal links. It
 * shares nothing with the signed-in shell.
 */
const PublicShell = () => {
  const { t } = useTranslation('common')
  const year = new Date().getFullYear()

  return (
    <div className='flex min-h-svh flex-col bg-gray-50 dark:bg-slate-950'>
      <header className='flex h-[var(--header-height)] shrink-0 items-center justify-between border-b border-gray-200 px-4 sm:px-6 dark:border-slate-800/60'>
        <Link to={routes.main} aria-label={t('shell.home')}>
          <SwetrixLogo withOperator />
        </Link>
        <div className='flex items-center gap-1.5'>
          <ThemeToggle />
          <LanguageMenu />
          <Link
            to={routes.signin}
            className='rounded-md px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-slate-900'
          >
            {t('titles.signin')}
          </Link>
          {isMwIdentityOnly ? null : (
            <Link
              to={routes.signup}
              className='rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-700 dark:bg-white dark:text-slate-900 dark:hover:bg-gray-200'
            >
              {t('header.signUp')}
            </Link>
          )}
        </div>
      </header>

      <main className='min-w-0 flex-1'>
        <Outlet />
      </main>

      <footer
        aria-label={t('ariaLabels.footer')}
        className='border-t border-gray-200 px-4 py-6 sm:px-6 dark:border-slate-800/60'
      >
        <div className='mx-auto flex max-w-7xl flex-col gap-4'>
          <nav className='flex flex-wrap gap-x-6 gap-y-2'>
            {legalLinks.map(({ key, href, internal }) =>
              internal ? (
                <Link key={key} to={href} className={linkClass}>
                  {t(`footer.${key}`)}
                </Link>
              ) : (
                <a
                  key={key}
                  href={href}
                  target='_blank'
                  rel='noopener noreferrer'
                  className={linkClass}
                >
                  {t(`footer.${key}`)}
                </a>
              ),
            )}
          </nav>
          {isSelfhosted ? <MwDeploymentNotice className='max-w-xl text-gray-700 dark:text-gray-200' /> : null}
          <p className='text-xs text-gray-500 dark:text-gray-400'>
            {`© 2021-${year} ${t('footer.copy')}`}
          </p>
        </div>
      </footer>
    </div>
  )
}

export default PublicShell
