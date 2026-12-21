import { createCookie } from 'react-router'

const browserCookie = createCookie('__Host-mw_oidc', {
  path: '/',
  maxAge: 300,
  secure: true,
  httpOnly: true,
  sameSite: 'lax',
})

interface OidcBrowserTransaction {
  binding: string
  remember: boolean
}

export function createOidcBrowserCookie(transaction: OidcBrowserTransaction) {
  return browserCookie.serialize(transaction)
}

export function clearOidcBrowserCookie() {
  return browserCookie.serialize('', { maxAge: 0 })
}

export async function readOidcBrowserCookie(request: Request) {
  const transaction = await browserCookie.parse(request.headers.get('Cookie'))
  if (
    typeof transaction?.binding !== 'string' ||
    !/^[A-Za-z0-9_-]{43}$/.test(transaction.binding) ||
    typeof transaction.remember !== 'boolean'
  ) {
    return null
  }

  return transaction as OidcBrowserTransaction
}
