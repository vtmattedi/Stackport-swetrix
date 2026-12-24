import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
  MetaFunction,
} from 'react-router'
import { data, redirect, useLoaderData } from 'react-router'
import type { SitemapFunction } from 'remix-sitemap'

import { serverFetch } from '~/api/api.server'
import OAuthConsent from '~/pages/OAuthConsent'
import type { ConsentRequest } from '~/pages/OAuthConsent'
import {
  createHeadersWithCookies,
  createOAuthReturnCookie,
  hasAuthTokens,
} from '~/utils/session.server'

export const meta: MetaFunction = () => [{ title: 'Connect an app' }]

export const sitemap: SitemapFunction = () => ({ exclude: true })

export const headers: HeadersFunction = ({ parentHeaders }) => {
  parentHeaders.set('X-Frame-Options', 'DENY')
  parentHeaders.set('Cache-Control', 'no-store')
  return parentHeaders
}

const requestId = (request: Request) => {
  const id = new URL(request.url).searchParams.get('request') || ''
  return /^[A-Za-z0-9_-]{16,64}$/.test(id) ? id : null
}

export async function loader({ request }: LoaderFunctionArgs) {
  const id = requestId(request)
  if (!id) return data({ error: 'invalid' as const }, { status: 400 })

  // Not signed in: sign in first, then come back to this page.
  if (!hasAuthTokens(request)) {
    throw redirect('/login', {
      headers: createHeadersWithCookies([
        createOAuthReturnCookie(`/oauth/consent?request=${id}`),
      ]),
    })
  }

  const result = await serverFetch<ConsentRequest>(
    request,
    `oauth/request/${id}`,
  )
  const headers = createHeadersWithCookies(result.cookies)
  headers.set('Cache-Control', 'no-store')
  if (result.error || !result.data)
    return data(
      { error: result.status === 404 ? ('expired' as const) : ('failed' as const) },
      { status: result.status || 500, headers },
    )
  return data({ consent: result.data }, { headers })
}

export async function action({ request }: ActionFunctionArgs) {
  const id = requestId(request)
  if (!id) return data({ error: 'invalid' as const }, { status: 400 })
  if (!hasAuthTokens(request)) throw redirect('/login')

  const form = await request.formData()
  const approve = form.get('decision') === 'approve'
  const restrictionType = String(form.get('restriction') || 'all')
  const restriction =
    restrictionType === 'group'
      ? { type: 'group', groupId: String(form.get('groupId') || '') }
      : restrictionType === 'projects'
        ? { type: 'projects', projectIds: form.getAll('projectIds').map(String) }
        : { type: 'all' }

  const result = await serverFetch<{ redirectTo: string }>(
    request,
    `oauth/request/${id}/decision`,
    {
      method: 'POST',
      body: {
        approve,
        scopes: form.getAll('scopes').map(String),
        restriction,
      },
    },
  )
  const headers = createHeadersWithCookies(result.cookies)
  if (result.error || !result.data?.redirectTo)
    return data(
      {
        error: 'failed' as const,
        message: Array.isArray(result.error)
          ? result.error.join(', ')
          : String(result.error || ''),
      },
      { status: result.status || 500, headers },
    )
  // Back to the app that asked (an https address, localhost, or an app scheme).
  return redirect(result.data.redirectTo, { headers })
}

export default function Index() {
  const loaderData = useLoaderData<typeof loader>()
  return <OAuthConsent data={loaderData} />
}
