import { useTranslation } from 'react-i18next'
import { redirect, useLoaderData } from 'react-router'
import type {
  HeadersFunction,
  LoaderFunctionArgs,
  MetaFunction,
} from 'react-router'
import type { SitemapFunction } from 'remix-sitemap'
import {
  getJWTBySSOHashServer,
  processSSOTokenCommunityEditionServer,
} from '~/api/api.server'
import {
  getOgImageUrl,
  isMwIdentityEnabled,
  isSelfhosted,
} from '~/lib/constants'

import Socialised from '~/pages/Auth/Socialised'
import { decidePostAuthRedirect } from '~/utils/auth'
import {
  clearOidcBrowserCookie,
  readOidcBrowserCookie,
} from '~/utils/mwIdentity.server'
import routes from '~/utils/routes'
import { getDescription, getPreviewImage, getTitle } from '~/utils/seo'
import {
  createAuthCookies,
  createHeadersWithCookies,
  createLastAuthMethodCookie,
} from '~/utils/session.server'

export const meta: MetaFunction = () => {
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const { t } = useTranslation('common')

  return [
    ...getTitle(t('titles.socialisation')),
    ...getDescription(t('description.default')),
    ...getPreviewImage(
      getOgImageUrl(t('titles.socialisation'), t('description.default')),
    ),
  ]
}

export const sitemap: SitemapFunction = () => ({
  exclude: true,
})

export const headers: HeadersFunction = ({ parentHeaders }) => {
  if (isSelfhosted) {
    parentHeaders.set('Cache-Control', 'no-store')
    parentHeaders.set('Referrer-Policy', 'no-referrer')
  }
  return parentHeaders
}

export async function loader({ request }: LoaderFunctionArgs) {
  if (!isSelfhosted) return { failed: false, emailUnverified: false }

  const { searchParams } = new URL(request.url)
  // Strip callback parameters before rendering an error page or loading any assets.
  if (
    !searchParams.has('code') &&
    !searchParams.has('state') &&
    !searchParams.has('error')
  ) {
    return {
      failed: true,
      emailUnverified: searchParams.get('reason') === 'email-unverified',
    }
  }

  const responseHeaders = new Headers({
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
  })
  const failed = (emailUnverified = false) =>
    redirect(
      emailUnverified ? `${routes.socialised}?reason=email-unverified` : routes.socialised,
      { headers: responseHeaders },
    )
  const code = searchParams.get('code')
  const state = searchParams.get('state')
  const issuer = searchParams.get('iss')
  const origin = process.env.BASE_URL

  if (
    !isMwIdentityEnabled ||
    !origin ||
    searchParams.has('error') ||
    !code ||
    !state ||
    !issuer ||
    ['code', 'state', 'iss'].some(
      (key) => searchParams.getAll(key).length !== 1,
    )
  ) {
    return failed()
  }

  const transaction = await readOidcBrowserCookie(request)
  if (!transaction) return failed()

  const callback = await processSSOTokenCommunityEditionServer(
    request,
    code,
    state,
    `${origin}${routes.socialised}`,
    issuer,
    transaction.binding,
  )
  if (callback.status !== 201) return failed(callback.error === 'email_unverified')

  const { data: result } = await getJWTBySSOHashServer(
    request,
    state,
    'openid-connect',
    transaction.binding,
  )
  if (!result || !('accessToken' in result)) return failed()

  const { remember } = transaction
  const needsTwoFactor = result.user.isTwoFactorAuthenticationEnabled
  const cookies = [
    ...createAuthCookies(result, remember && !needsTwoFactor),
    await clearOidcBrowserCookie(),
  ]
  if (!needsTwoFactor)
    cookies.push(createLastAuthMethodCookie('openid-connect', remember))
  const headers = createHeadersWithCookies(cookies)
  responseHeaders.forEach((value, name) => headers.set(name, value))

  return redirect(
    needsTwoFactor
      ? `${routes.signin}?show_2fa_screen=true&auth_method=openid-connect&dont_remember=${!remember}`
      : decidePostAuthRedirect(result.user),
    { headers },
  )
}

export default function Index() {
  const { failed, emailUnverified } = useLoaderData<typeof loader>()
  return <Socialised failed={failed} emailUnverified={emailUnverified} />
}
