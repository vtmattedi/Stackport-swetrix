import _endsWith from 'lodash/endsWith'
import _includes from 'lodash/includes'
import _startsWith from 'lodash/startsWith'
import { useEffect } from 'react'
import { useLocation, useSearchParams, Outlet } from 'react-router'
import 'dayjs/locale/uk'
import { Toaster } from 'sonner'

import Footer from '~/components/Footer'
import Header from '~/components/Header'
import AppShell from '~/components/shell/AppShell'
import PublicShell from '~/components/shell/PublicShell'
import { isMwIdentityEnabled, isMwIdentityOnly, stripLangFromPath } from '~/lib/constants'
import { useAuth } from '~/providers/AuthProvider'
import { trackSessionReplay } from '~/utils/analytics'
import routesPath from '~/utils/routes'

import { useTheme } from './providers/ThemeProvider'

const App = () => {
  const { pathname: rawPathname } = useLocation()
  const pathname = stripLangFromPath(rawPathname)
  const { theme } = useTheme()
  const { isAuthenticated } = useAuth()
  const [searchParams] = useSearchParams()

  useEffect(() => {
    trackSessionReplay()
  }, [])

  const toaster = (
    <Toaster theme={theme} toastOptions={{ duration: 5000 }} />
  )

  if (isMwIdentityEnabled && isMwIdentityOnly && pathname === routesPath.signin) {
    return (
      <div className='flex min-h-svh flex-col bg-[#f8f7f5] dark:bg-slate-950'>
        <Outlet />
        {toaster}
        <Footer compactMwLogin />
      </div>
    )
  }

  const isOnboardingPage = pathname === routesPath.onboarding

  // The OAuth consent page is a focused dialog: no sidebar, header or footer.
  if (pathname === '/oauth/consent') {
    return (
      <>
        <Outlet />
        {toaster}
      </>
    )
  }
  const isProjectViewPage =
    _startsWith(pathname, '/projects/') &&
    !_endsWith(pathname, '/new') &&
    !_endsWith(pathname, '/subscribers/invite') &&
    !_endsWith(pathname, '/subscribers/invite') &&
    !_includes(pathname, '/alerts/') &&
    !_includes(pathname, '/settings/')

  const routesWithOutHeader = [
    routesPath.main,
    routesPath.demo,
    routesPath.performance,
    routesPath.errorTracking,
    routesPath.captchaLanding,
    routesPath.gaAlternative,
    routesPath.agencies,
  ]

  // Signed-in pages and project pages get the sidebar and topbar. Embedded
  // views stay bare.
  const isEmbedded = searchParams.get('embedded') === 'true'
  if (
    (isAuthenticated || isProjectViewPage) &&
    !isEmbedded &&
    !isOnboardingPage &&
    pathname !== routesPath.demo &&
    !_includes(routesWithOutHeader, pathname)
  ) {
    return (
      <>
        <AppShell />
        {toaster}
      </>
    )
  }

  // Everything else a signed-out visitor sees is isolated from the app shell.
  if (
    !isAuthenticated &&
    !isEmbedded &&
    !isOnboardingPage &&
    pathname !== routesPath.demo &&
    !_includes(routesWithOutHeader, pathname)
  ) {
    return (
      <>
        <PublicShell />
        {toaster}
      </>
    )
  }

  return (
    <>
      {!_includes(routesWithOutHeader, pathname) &&
      !isProjectViewPage &&
      !isOnboardingPage ? (
        <Header />
      ) : null}
      <Outlet />
      {toaster}
      {!isProjectViewPage &&
      !isOnboardingPage &&
      pathname !== routesPath.demo ? (
        <Footer />
      ) : null}
    </>
  )
}

export default App
