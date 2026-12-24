import {
  data,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from 'react-router'
import { serverFetch } from '~/api/api.server'
import {
  createHeadersWithCookies,
  redirectIfNotAuthenticated,
} from '~/utils/session.server'

const respond = (result: Awaited<ReturnType<typeof serverFetch>>) => {
  const headers = createHeadersWithCookies(result.cookies)
  headers.set('Cache-Control', 'no-store')
  return data(result.error ? { error: result.error } : (result.data ?? {}), {
    status: result.status,
    headers,
  })
}

export async function loader({ request }: LoaderFunctionArgs) {
  redirectIfNotAuthenticated(request)
  return respond(await serverFetch(request, 'oauth/connections'))
}

export async function action({ request }: ActionFunctionArgs) {
  redirectIfNotAuthenticated(request)
  const fetchSite = request.headers.get('sec-fetch-site')
  if (
    fetchSite === 'cross-site' ||
    !request.headers.get('content-type')?.startsWith('application/json')
  ) {
    return data({ error: 'Invalid request' }, { status: 403 })
  }
  const body = await request.json().catch(() => null)
  const id = body?.id
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id))
    return data({ error: 'Invalid request' }, { status: 400 })
  return respond(
    await serverFetch(request, `oauth/connections/${id}`, { method: 'DELETE' }),
  )
}
