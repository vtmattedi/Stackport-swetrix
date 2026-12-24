import { ApiKeyScope } from '../api-key/api-key.types'

/**
 * What a connected app can be granted, as the consent page presents it.
 * Presets are the default view; individual scopes are behind "Customise".
 */
export interface ScopePreset {
  id: 'read' | 'manage' | 'write'
  scopes: ApiKeyScope[]
  /** Only administrators may grant this preset. */
  adminOnly: boolean
}

export const SCOPE_PRESETS: ScopePreset[] = [
  {
    id: 'read',
    adminOnly: false,
    scopes: [
      'analytics:read',
      'events:read',
      'errors:read',
      'goals:read',
      'flags:read',
      'projects:read',
      'funnels:read',
      'annotations:read',
      'groups:read',
      'replays:read',
    ],
  },
  {
    id: 'write',
    adminOnly: false,
    scopes: ['annotations:write', 'funnels:write', 'errors:write'],
  },
  {
    id: 'manage',
    adminOnly: true,
    scopes: ['projects:write', 'groups:write'],
  },
]

export const ALL_OAUTH_SCOPES: ApiKeyScope[] = [
  ...new Set(SCOPE_PRESETS.flatMap((preset) => preset.scopes)),
]

/** Scopes that change administrator-managed things; the server refuses them for everyone else. */
export const ADMIN_ONLY_SCOPES = new Set<ApiKeyScope>(
  SCOPE_PRESETS.filter((preset) => preset.adminOnly).flatMap(
    (preset) => preset.scopes,
  ),
)

/**
 * Narrows a request to what the user may grant. Writing implies reading, as
 * it does for API keys.
 */
export function clampScopes(
  requested: string[],
  isAdmin: boolean,
): ApiKeyScope[] {
  const granted = new Set<ApiKeyScope>()
  for (const scope of requested) {
    if (!ALL_OAUTH_SCOPES.includes(scope as ApiKeyScope)) continue
    if (!isAdmin && ADMIN_ONLY_SCOPES.has(scope as ApiKeyScope)) continue
    granted.add(scope as ApiKeyScope)
    if (scope.endsWith(':write'))
      granted.add(scope.replace(':write', ':read') as ApiKeyScope)
  }
  return [...granted]
}

export type Restriction =
  | { type: 'all' }
  | { type: 'group'; groupId: string }
  | { type: 'projects'; projectIds: string[] }

const MAX_REDIRECT_URIS = 10
const MAX_URI_LENGTH = 2000
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])
/** Schemes that would run code or read local data when a browser is sent to them. */
const BLOCKED_SCHEMES = new Set([
  'javascript:',
  'data:',
  'file:',
  'vbscript:',
  'blob:',
  'about:',
])

/** Why a redirect URI is refused at registration, or null when it is fine. */
export function redirectUriProblem(uri: string): string | null {
  if (typeof uri !== 'string' || uri.length > MAX_URI_LENGTH)
    return 'redirect_uris must be valid URLs'
  let url: URL
  try {
    url = new URL(uri)
  } catch {
    return 'redirect_uris must be valid URLs'
  }
  if (url.username || url.password)
    return 'redirect_uris must not carry credentials'
  if (url.hash) return 'redirect_uris must not contain a fragment'
  if (BLOCKED_SCHEMES.has(url.protocol))
    return `redirect_uris may not use the ${url.protocol} scheme`
  if (url.protocol === 'https:') return null
  if (url.protocol === 'http:')
    return LOOPBACK_HOSTS.has(url.hostname)
      ? null
      : 'http redirect_uris are only allowed on localhost'
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(uri)
    ? null
    : 'redirect_uris must use https, localhost, or an app scheme such as app://callback'
}

export const MAX_CLIENT_REDIRECT_URIS = MAX_REDIRECT_URIS
