import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { createHash, randomBytes, randomUUID } from 'crypto'
import { isAdminUser } from '../common/admin'
import { redis } from '../common/constants'
import { clickhouse } from '../common/integrations/clickhouse'
import { ApiKeyScope } from '../api-key/api-key.types'
import { ApiKeyStore } from '../api-key/api-key.store'
import {
  ALL_OAUTH_SCOPES,
  MAX_CLIENT_REDIRECT_URIS,
  Restriction,
  SCOPE_PRESETS,
  clampScopes,
  redirectUriProblem,
} from './oauth.scopes'

export const ACCESS_TOKEN_TTL_S = 60 * 60
export const REFRESH_TOKEN_TTL_S = 30 * 24 * 60 * 60
const REQUEST_TTL_S = 10 * 60
const CODE_TTL_S = 60
const MAX_CLIENTS = 1000

const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex')
const b64url = (buffer: Buffer) => buffer.toString('base64url')
const iso = (ms = Date.now()) => new Date(ms).toISOString()

export const OAUTH_ACCESS_PREFIX = 'swo_'
const REFRESH_PREFIX = 'swr_'

export interface OAuthClient {
  id: string
  name: string
  redirectUris: string[]
}

interface PendingRequest {
  clientId: string
  redirectUri: string
  codeChallenge: string
  state: string | null
  scopes: string[]
  resource: string | null
}

interface AuthorizationCode {
  userId: string
  clientId: string
  redirectUri: string
  codeChallenge: string
  scopes: ApiKeyScope[]
  restriction: Restriction
}

interface TokenRow {
  id: string
  tokenHash: string
  kind: 'access' | 'refresh'
  userId: string
  clientId: string
  familyId: string
  scopes: string
  allProjects: number
  projectIds: string
  restriction: string
  created: string
  connected: string
  expiresAt: string
  usedAt: string
  revokedAt: string
  version: number
}

/** The OAuth server's own failures, shaped as RFC 6749 error responses. */
export class OAuthError extends Error {
  constructor(
    readonly error: string,
    description: string,
    readonly status = 400,
  ) {
    super(description)
  }
}

@Injectable()
export class OAuthService {
  constructor(private readonly keys: ApiKeyStore) {}

  issuer() {
    const base = process.env.BASE_URL
    if (!base) throw new Error('BASE_URL is required for OAuth')
    return base.replace(/\/+$/, '')
  }

  metadata() {
    const issuer = this.issuer()
    return {
      issuer,
      authorization_endpoint: `${issuer}/oauth/authorize`,
      token_endpoint: `${issuer}/oauth/token`,
      registration_endpoint: `${issuer}/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: ALL_OAUTH_SCOPES,
    }
  }

  resourceMetadata() {
    const issuer = this.issuer()
    return {
      resource: `${issuer}/mcp`,
      authorization_servers: [issuer],
      scopes_supported: ALL_OAUTH_SCOPES,
      bearer_methods_supported: ['header'],
    }
  }

  // ---------------------------------------------------------------- clients

  private async query<T>(query: string, query_params: Record<string, unknown>) {
    return (await (await clickhouse.query({ query, query_params })).json<T>())
      .data
  }

  private async insert(table: string, values: object[]) {
    await clickhouse.insert({
      table,
      format: 'JSONEachRow',
      values,
      clickhouse_settings: { async_insert: 0, wait_for_async_insert: 1 },
    })
  }

  async getClient(id: string): Promise<OAuthClient | null> {
    if (typeof id !== 'string' || !/^swc_[a-f0-9]{24}$/.test(id)) return null
    const [row] = await this.query<{
      id: string
      name: string
      redirectUris: string
    }>('SELECT id, name, redirectUris FROM oauth_client WHERE id = {id:String}', {
      id,
    })
    return row
      ? { id: row.id, name: row.name, redirectUris: JSON.parse(row.redirectUris) }
      : null
  }

  /** Dynamic client registration (RFC 7591). Every client is public and uses PKCE. */
  async registerClient(input: {
    client_name?: unknown
    redirect_uris?: unknown
  }) {
    const uris = input.redirect_uris
    if (
      !Array.isArray(uris) ||
      uris.length < 1 ||
      uris.length > MAX_CLIENT_REDIRECT_URIS
    )
      throw new OAuthError(
        'invalid_redirect_uri',
        `redirect_uris must list 1 to ${MAX_CLIENT_REDIRECT_URIS} URLs`,
      )
    for (const uri of uris) {
      const problem = redirectUriProblem(uri)
      if (problem) throw new OAuthError('invalid_redirect_uri', problem)
    }
    const name = (
      typeof input.client_name === 'string' ? input.client_name : 'MCP client'
    )
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .trim()
      .slice(0, 80)
    const [{ n }] = await this.query<{ n: string }>(
      'SELECT count() AS n FROM oauth_client',
      {},
    )
    if (Number(n) >= MAX_CLIENTS)
      throw new OAuthError(
        'invalid_client_metadata',
        'Too many registered clients. Try again later.',
        503,
      )
    const id = `swc_${randomBytes(12).toString('hex')}`
    await this.insert('oauth_client', [
      {
        id,
        name: name || 'MCP client',
        redirectUris: JSON.stringify(uris),
        created: iso(),
      },
    ])
    return {
      client_id: id,
      client_name: name || 'MCP client',
      client_id_issued_at: Math.floor(Date.now() / 1000),
      redirect_uris: uris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    }
  }

  // ---------------------------------------------------------- authorization

  /**
   * Validates an authorization request. A bad client or redirect is never
   * redirected to (it could be an open redirect); anything else comes back as
   * an error the caller sends to the client's redirect URI.
   */
  async startAuthorization(query: Record<string, string | undefined>) {
    const client = await this.getClient(query.client_id)
    if (!client)
      throw new BadRequestException('Unknown client. Register the client first.')
    if (!client.redirectUris.includes(query.redirect_uri))
      throw new BadRequestException('The redirect URI is not registered.')
    const redirectError = (error: string, description: string) => ({
      redirectTo: this.withParams(query.redirect_uri, {
        error,
        error_description: description,
        state: query.state,
      }),
    })
    if (query.response_type !== 'code')
      return redirectError('unsupported_response_type', 'Use response_type=code')
    if (
      !query.code_challenge ||
      query.code_challenge_method !== 'S256' ||
      !/^[A-Za-z0-9_-]{43,128}$/.test(query.code_challenge)
    )
      return redirectError('invalid_request', 'PKCE with S256 is required')
    const id = b64url(randomBytes(24))
    const pending: PendingRequest = {
      clientId: client.id,
      redirectUri: query.redirect_uri,
      codeChallenge: query.code_challenge,
      state: query.state ?? null,
      scopes: (query.scope || '').split(/\s+/).filter(Boolean),
      resource: query.resource ?? null,
    }
    await redis.set(`oauth:request:${id}`, JSON.stringify(pending), 'EX', REQUEST_TTL_S)
    return { requestId: id }
  }

  private async pending(id: string): Promise<PendingRequest> {
    const raw = typeof id === 'string' ? await redis.get(`oauth:request:${id}`) : null
    if (!raw) throw new NotFoundException('This request has expired. Start again from the app.')
    return JSON.parse(raw)
  }

  /** What the consent page shows for one pending request. */
  async describeRequest(requestId: string, userId: string) {
    const pending = await this.pending(requestId)
    const client = await this.getClient(pending.clientId)
    if (!client) throw new NotFoundException('Unknown client')
    const isAdmin = await isAdminUser(userId)
    const requested = pending.scopes.length
      ? clampScopes(pending.scopes, true)
      : ALL_OAUTH_SCOPES
    const available = clampScopes(requested, isAdmin)
    const projects = await this.keys.accessibleProjects(userId)
    const groups = await this.query<{ id: string; name: string; count: string }>(
      `SELECT g.id AS id, g.name AS name, count(DISTINCT gp.projectId) AS count
       FROM project_group g
       LEFT JOIN project_group_project gp ON gp.groupId = g.id
       WHERE ${isAdmin ? '1' : `g.id IN (SELECT groupId FROM project_group_member WHERE userId = {userId:String})`}
       GROUP BY g.id, g.name ORDER BY g.name`,
      { userId },
    )
    return {
      client: {
        name: client.name,
        redirectHost: new URL(pending.redirectUri).host || pending.redirectUri,
      },
      requestedScopes: requested,
      availableScopes: available,
      presets: SCOPE_PRESETS.filter((preset) => !preset.adminOnly || isAdmin).map(
        (preset) => ({
          id: preset.id,
          scopes: preset.scopes.filter((scope) => available.includes(scope)),
        }),
      ).filter((preset) => preset.scopes.length > 0),
      isAdmin,
      projects,
      groups: groups.map((group) => ({
        id: group.id,
        name: group.name,
        projectCount: Number(group.count),
      })),
    }
  }

  async decide(
    requestId: string,
    userId: string,
    decision: { approve: boolean; scopes?: string[]; restriction?: Restriction },
  ) {
    const pending = await this.pending(requestId)
    // One decision per request.
    if ((await redis.del(`oauth:request:${requestId}`)) === 0)
      throw new NotFoundException('This request has already been answered.')
    if (!decision.approve)
      return {
        redirectTo: this.withParams(pending.redirectUri, {
          error: 'access_denied',
          error_description: 'The user declined the request.',
          state: pending.state ?? undefined,
        }),
      }
    const isAdmin = await isAdminUser(userId)
    const allowed = pending.scopes.length
      ? clampScopes(pending.scopes, true)
      : ALL_OAUTH_SCOPES
    const scopes = clampScopes(
      (decision.scopes || []).filter((scope) =>
        allowed.includes(scope as ApiKeyScope),
      ),
      isAdmin,
    )
    if (!scopes.length)
      throw new BadRequestException('Choose at least one permission')
    const restriction = await this.validateRestriction(
      userId,
      scopes,
      decision.restriction || { type: 'all' },
    )
    const code = b64url(randomBytes(32))
    const grant: AuthorizationCode = {
      userId,
      clientId: pending.clientId,
      redirectUri: pending.redirectUri,
      codeChallenge: pending.codeChallenge,
      scopes,
      restriction,
    }
    await redis.set(`oauth:code:${sha256(code)}`, JSON.stringify(grant), 'EX', CODE_TTL_S)
    return {
      redirectTo: this.withParams(pending.redirectUri, {
        code,
        state: pending.state ?? undefined,
      }),
    }
  }

  private async validateRestriction(
    userId: string,
    scopes: ApiKeyScope[],
    restriction: Restriction,
  ): Promise<Restriction> {
    const accessible = (await this.keys.accessibleProjects(userId)).map(
      (project) => project.id,
    )
    if (restriction.type === 'projects') {
      const ids = [...new Set(restriction.projectIds || [])]
      if (!ids.length || ids.some((id) => !accessible.includes(id)))
        throw new ForbiddenException('Choose projects you have access to')
      return { type: 'projects', projectIds: ids }
    }
    if (restriction.type === 'group') {
      const groups = await this.keys.groupsOf(userId)
      if (!groups.includes(restriction.groupId))
        throw new ForbiddenException('Choose a group you can see')
      return { type: 'group', groupId: restriction.groupId }
    }
    // Account-wide operations need an app that is not limited to some projects.
    return { type: 'all' }
  }

  private async resolveProjects(userId: string, restriction: Restriction) {
    if (restriction.type === 'all') return { allProjects: true, projectIds: [] }
    if (restriction.type === 'projects')
      return { allProjects: false, projectIds: restriction.projectIds }
    return {
      allProjects: false,
      projectIds: await this.keys.groupProjectIds(restriction.groupId),
    }
  }

  withParams(base: string, params: Record<string, string | undefined>) {
    const url = new URL(base)
    for (const [key, value] of Object.entries(params))
      if (value !== undefined) url.searchParams.set(key, value)
    return url.toString()
  }

  // ----------------------------------------------------------------- tokens

  private row(
    partial: Pick<
      TokenRow,
      'kind' | 'userId' | 'clientId' | 'familyId' | 'connected'
    > &
      Partial<TokenRow>,
  ): TokenRow {
    return {
      id: randomUUID(),
      tokenHash: '',
      scopes: '[]',
      allProjects: 0,
      projectIds: '[]',
      restriction: '{"type":"all"}',
      created: iso(),
      expiresAt: iso(),
      usedAt: '',
      revokedAt: '',
      version: Date.now(),
      ...partial,
    }
  }

  private async issue(grant: {
    userId: string
    clientId: string
    scopes: ApiKeyScope[]
    restriction: Restriction
    familyId: string
    connected: string
  }) {
    const resolved = await this.resolveProjects(grant.userId, grant.restriction)
    const access = `${OAUTH_ACCESS_PREFIX}${randomBytes(32).toString('hex')}`
    const refresh = `${REFRESH_PREFIX}${randomBytes(32).toString('hex')}`
    const common = {
      userId: grant.userId,
      clientId: grant.clientId,
      familyId: grant.familyId,
      connected: grant.connected,
      scopes: JSON.stringify(grant.scopes),
      allProjects: Number(resolved.allProjects),
      projectIds: JSON.stringify(resolved.projectIds),
      restriction: JSON.stringify(grant.restriction),
    }
    await this.insert('oauth_token', [
      this.row({
        ...common,
        kind: 'access',
        tokenHash: sha256(access),
        expiresAt: iso(Date.now() + ACCESS_TOKEN_TTL_S * 1000),
      }),
      this.row({
        ...common,
        kind: 'refresh',
        tokenHash: sha256(refresh),
        expiresAt: iso(Date.now() + REFRESH_TOKEN_TTL_S * 1000),
      }),
    ])
    return {
      access_token: access,
      token_type: 'Bearer',
      expires_in: ACCESS_TOKEN_TTL_S,
      refresh_token: refresh,
      scope: grant.scopes.join(' '),
    }
  }

  async exchangeCode(input: {
    client_id?: string
    code?: string
    code_verifier?: string
    redirect_uri?: string
  }) {
    const client = await this.getClient(input.client_id || '')
    if (!client) throw new OAuthError('invalid_client', 'Unknown client', 401)
    const key = `oauth:code:${sha256(String(input.code || ''))}`
    // GETDEL: a code works once even under concurrent requests.
    const raw = await redis.getdel(key)
    if (!raw) throw new OAuthError('invalid_grant', 'The code is invalid or expired')
    const grant: AuthorizationCode = JSON.parse(raw)
    const verifier = String(input.code_verifier || '')
    if (
      grant.clientId !== client.id ||
      grant.redirectUri !== input.redirect_uri ||
      !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) ||
      b64url(createHash('sha256').update(verifier).digest()) !== grant.codeChallenge
    )
      throw new OAuthError('invalid_grant', 'The code does not match this request')
    return this.issue({
      ...grant,
      familyId: randomUUID(),
      connected: iso(),
    })
  }

  async refresh(input: { client_id?: string; refresh_token?: string }) {
    const client = await this.getClient(input.client_id || '')
    if (!client) throw new OAuthError('invalid_client', 'Unknown client', 401)
    const [row] = await this.query<TokenRow>(
      `SELECT * FROM oauth_token FINAL WHERE tokenHash = {hash:String} AND kind = 'refresh'`,
      { hash: sha256(String(input.refresh_token || '')) },
    )
    if (!row || row.clientId !== client.id)
      throw new OAuthError('invalid_grant', 'The refresh token is invalid')
    if (row.revokedAt || row.expiresAt < iso())
      throw new OAuthError('invalid_grant', 'The refresh token is no longer valid')
    if (row.usedAt) {
      // A rotated token came back: assume it leaked and end the whole connection.
      await this.revokeFamily(row.userId, row.familyId)
      throw new OAuthError('invalid_grant', 'The refresh token was already used')
    }
    await this.insert('oauth_token', [
      { ...row, usedAt: iso(), version: Date.now() },
    ])
    return this.issue({
      userId: row.userId,
      clientId: row.clientId,
      scopes: JSON.parse(row.scopes),
      restriction: JSON.parse(row.restriction),
      familyId: row.familyId,
      connected: row.connected,
    })
  }

  /** Resolves an access token for the API-key guard, or null. */
  async authenticate(secret: string) {
    const [row] = await this.query<TokenRow>(
      `SELECT * FROM oauth_token FINAL WHERE tokenHash = {hash:String} AND kind = 'access'`,
      { hash: sha256(secret) },
    )
    if (!row || row.revokedAt || row.expiresAt < iso()) return null
    return {
      userId: row.userId,
      principal: {
        id: row.id,
        scopes: JSON.parse(row.scopes) as ApiKeyScope[],
        projectIds: JSON.parse(row.projectIds) as string[],
        allProjects: Boolean(row.allProjects),
        unrestricted: false,
        oauth: true,
      },
    }
  }

  // ------------------------------------------------------------ connections

  async connections(userId: string) {
    const rows = await this.query<TokenRow>(
      `SELECT * FROM oauth_token FINAL WHERE userId = {userId:String} AND kind = 'refresh' AND revokedAt = '' AND expiresAt > {now:String}`,
      { userId, now: iso() },
    )
    const families = new Map<string, TokenRow>()
    for (const row of rows) {
      const current = families.get(row.familyId)
      if (!current || row.created > current.created) families.set(row.familyId, row)
    }
    const result = []
    for (const row of families.values()) {
      const client = await this.getClient(row.clientId)
      result.push({
        id: row.familyId,
        clientName: client?.name ?? 'Unknown app',
        scopes: JSON.parse(row.scopes),
        restriction: JSON.parse(row.restriction),
        connected: row.connected,
        lastRefreshed: row.created,
      })
    }
    return result.sort((a, b) => b.connected.localeCompare(a.connected))
  }

  /** Ends a connection: every token it ever held stops working. */
  async revokeFamily(userId: string, familyId: string) {
    const rows = await this.query<TokenRow>(
      `SELECT * FROM oauth_token FINAL WHERE userId = {userId:String} AND familyId = {familyId:String} AND revokedAt = ''`,
      { userId, familyId },
    )
    if (!rows.length) return false
    const now = iso()
    await this.insert(
      'oauth_token',
      rows.map((row) => ({ ...row, revokedAt: now, version: Date.now() })),
    )
    return true
  }
}
