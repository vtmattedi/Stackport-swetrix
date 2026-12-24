import { createHash, randomBytes, randomUUID } from 'crypto'
import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { JwtService } from '@nestjs/jwt'
import { genSalt, hash, compare } from 'bcrypt'

import _isEmpty from 'lodash/isEmpty'
import { isEmail } from 'class-validator'
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose'

import {
  saveRefreshTokenClickhouse,
  findRefreshTokenClickhouse,
  deleteRefreshTokenClickhouse,
  assignUnassignedProjectsToUserClickhouse,
  deleteAllRefreshTokensClickhouse,
} from '../common/utils'
import {
  JWT_ACCESS_TOKEN_SECRET,
  JWT_ACCESS_TOKEN_LIFETIME,
  JWT_REFRESH_TOKEN_LIFETIME,
  REDIS_OIDC_SESSION_KEY,
  redis,
  IS_REGISTRATION_DISABLED,
  JWT_REFRESH_TOKEN_SECRET,
} from '../common/constants'
import { UserService } from '../user/user.service'
import { User } from '../common/types'
import { MailerService } from '../mailer/mailer.service'
import { LetterTemplate } from '../mailer/letter'
import { subjectId } from '../common/oidc-subject'

const REDIS_OIDC_SESSION_TIMEOUT = 60 * 5 // 5 minutes
const getOIDCRedisKey = (uuid: string) => `${REDIS_OIDC_SESSION_KEY}:${uuid}`
const generateOIDCState = () => `openid-connect:${randomUUID()}`
const bindingHash = (value: string) =>
  createHash('sha256').update(value).digest('hex')
const managedUser = (id: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
    id,
  )
const validBinding = (s: string) =>
  typeof s === 'string' && /^[A-Za-z0-9_-]{43}$/.test(s)
const compareDelete = async (key: string, value: string) =>
  Number(
    await redis.eval(
      'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end',
      1,
      key,
      value,
    ),
  ) === 1
const basicPart = (value: string) =>
  new URLSearchParams({ v: value }).toString().slice(2)

interface OidcTokens {
  access_token: string
  id_token: string
  token_type: string
}

interface OidcUserInfo {
  sub: string
  email?: string
  email_verified?: boolean
  mw_role?: string
}

interface OidcDiscovery {
  issuer: string
  authorization_endpoint: string
  token_endpoint: string
  jwks_uri: string
  userinfo_endpoint: string
  code_challenge_methods_supported: string[]
  id_token_signing_alg_values_supported: string[]
  token_endpoint_auth_methods_supported: string[]
  authorization_response_iss_parameter_supported: boolean
}

function supports(values: unknown, value: string): boolean {
  return Array.isArray(values) && values.includes(value)
}

const oidcCallbackErrors = {
  invalid_browser_binding: 'Invalid OIDC callback issuer, binding or redirect URI',
  expired_transaction: 'OIDC transaction expired or consumed',
  invalid_transaction: 'Invalid or reused OIDC transaction',
  invalid_token_response: 'Invalid OIDC token response',
  invalid_token_identity: 'Invalid MW ID token claims',
  invalid_token_nonce: 'Invalid MW ID token claims',
  invalid_token_audience: 'Invalid MW ID token claims',
  invalid_token_times: 'Invalid MW ID token claims',
  invalid_access_token_hash: 'Invalid MW ID token claims',
  invalid_userinfo_subject: 'UserInfo subject mismatch',
  provisioning_disabled: 'OIDC account provisioning is disabled',
  email_unverified: 'A verified email is required for a new analytics profile',
  invalid_profile_email: 'Invalid profile email',
} as const

export class OidcCallbackException extends BadRequestException {
  constructor(readonly code: keyof typeof oidcCallbackErrors) {
    super(oidcCallbackErrors[code])
  }
}

@Injectable()
export class AuthService {
  private oidcJwks?: ReturnType<typeof createRemoteJWKSet>
  private oidcJwksUrl?: string

  constructor(
    private readonly configService: ConfigService,
    private readonly jwtService: JwtService,
    private readonly userService: UserService,
    private readonly mailerService: MailerService,
  ) {}

  private async createSha1Hash(text: string): Promise<string> {
    return new Promise((resolve) => {
      const sha1sum = createHash('sha1')
        .update(text)
        .digest('hex')
        .toUpperCase()
      resolve(sha1sum)
    })
  }

  public async checkIfLeaked(potentialPassword: string): Promise<boolean> {
    const sha1Hash = await this.createSha1Hash(potentialPassword)
    const firstFiveChars = sha1Hash.slice(0, 5)
    const lastChars = sha1Hash.slice(5)

    const response = await fetch(
      `https://api.pwnedpasswords.com/range/${firstFiveChars}`,
    )

    if (!response.ok) {
      console.error(
        `[ERROR][AuthService -> checkIfLeaked]: Failed to get pwned passwords for ${firstFiveChars}: ${response.status}`,
      )
      return false
    }

    const body = await response.text()
    return body.includes(lastChars)
  }

  public async hashPassword(password: string): Promise<string> {
    const salt = await genSalt(10)
    return hash(password, salt)
  }

  public async generateJwtAccessToken(
    userId: string,
    isSecondFactorAuthenticated = false,
  ) {
    return this.jwtService.signAsync(
      {
        sub: userId,
        isSecondFactorAuthenticated,
      },
      {
        algorithm: 'HS256',
        expiresIn: JWT_ACCESS_TOKEN_LIFETIME,
        secret: JWT_ACCESS_TOKEN_SECRET,
      },
    )
  }

  public async createUser(email: string, password: string) {
    const hashedPassword = await this.hashPassword(password)

    return this.userService.create({
      email,
      password: hashedPassword, // Using the password field is incorrect.
    })
  }

  private generateRandomPassword(length = 48): string {
    return randomBytes(64).toString('hex').slice(0, length)
  }

  private async getOrCreateOidcUser(
    issuer: string,
    sub: string,
    info: OidcUserInfo,
  ) {
    const id = subjectId(issuer, sub)
    const placeholder = `${id}@mw-identity.invalid`
    const existing = await this.userService.findOne({ id })
    if (!existing?.id && this.configService.get('OIDC_ALLOW_PROVISIONING') !== 'true') {
      throw new OidcCallbackException('provisioning_disabled')
    }
    const verifiedEmail =
      info.email_verified === true && typeof info.email === 'string'
        ? info.email.trim().toLowerCase()
        : null
    if (
      (!existing?.id || existing.email === placeholder) &&
      verifiedEmail === null &&
      this.configService.get('OIDC_ALLOW_UNVERIFIED_EMAIL') !== 'true'
    ) {
      throw new OidcCallbackException('email_unverified')
    }
    if (existing?.id) return existing
    // Email is also used to look up project invitees. An unverified claim cannot own that address.
    const email = verifiedEmail ?? placeholder
    if (email.length > 254 || !isEmail(email)) {
      throw new OidcCallbackException('invalid_profile_email')
    }
    const lock = 'mw-oidc:provisioning-lock'
    const lease = randomUUID()
    if ((await redis.set(lock, lease, 'EX', 120, 'NX')) !== 'OK') {
      throw new ConflictException(
        'Provisioning in progress; start sign-in again',
      )
    }
    try {
      const current = await this.userService.findOne({ id })
      if (current?.id) return current
      if (await this.userService.hasEmailIgnoringCase(email)) {
        throw new ConflictException(
          'Existing email belongs to a different local account; explicit linking is required',
        )
      }
      const password = await this.hashPassword(this.generateRandomPassword(48))
      const first = (await this.userService.count()) === 0
      const created = await this.userService.create({ email, password }, id)
      if (!created?.id)
        throw new InternalServerErrorException('Could not provision local user')
      if (first) await this.assignUnassignedProjectsToUser(id)
      return created
    } finally {
      await compareDelete(lock, lease)
    }
  }

  async isRegistrationDisabled() {
    const usersCount = await this.userService.count()

    if (usersCount === 0) {
      return false
    }

    return IS_REGISTRATION_DISABLED
  }

  private async deleteAllProjectCacheKeys() {
    const matchPattern = 'pid_*'
    const scanCount = 1000

    try {
      let cursor = '0'

      do {
        const [nextCursor, keys] = await redis.scan(
          cursor,
          'MATCH',
          matchPattern,
          'COUNT',
          scanCount,
        )

        if (keys && keys.length > 0) {
          const pipeline = redis.pipeline()
          for (const key of keys) {
            pipeline.del(key)
          }
          await pipeline.exec()
        }

        cursor = nextCursor
      } while (cursor !== '0')
    } catch (reason) {
      console.error(
        `[ERROR][AuthService -> deleteAllProjectCacheKeys]: ${reason}`,
      )
    }
  }

  // Before Swetrix CE v4 there could only be a single user, with login / password set in .env file
  // Because of that, projects were stored without an adminId as it was not needed
  // Unassigned projects are only possible when migrating from Swetrix CE v3 to v4, so people who migrated are
  // going to create an account anyway, so it's safe to assign them to the user
  async assignUnassignedProjectsToUser(userId: string) {
    await assignUnassignedProjectsToUserClickhouse(userId)
    await this.deleteAllProjectCacheKeys()
  }

  public async sendResetPasswordEmail(
    userId: string,
    email: string,
    headers: Record<string, string>,
  ) {
    if (managedUser(userId)) return
    const urlBase = headers.origin || ''

    const token = randomUUID()
    const url = `${urlBase}/password-reset/${token}`

    await redis.set(`password_reset:${token}`, userId, 'EX', 60 * 60 * 12)

    await this.mailerService.sendEmail(
      email,
      LetterTemplate.ConfirmPasswordChange,
      {
        url,
      },
    )
  }

  public async invalidatePasswordResetTokens(userId: string): Promise<void> {
    try {
      let cursor = '0'
      const scanCount = 100

      do {
        const [nextCursor, keys] = await redis.scan(
          cursor,
          'MATCH',
          'password_reset:*',
          'COUNT',
          scanCount,
        )

        if (keys && keys.length > 0) {
          const values = await redis.mget(...keys)
          const pipeline = redis.pipeline()

          for (let i = 0; i < keys.length; i++) {
            if (values[i] === userId) {
              pipeline.del(keys[i])
            }
          }

          await pipeline.exec()
        }

        cursor = nextCursor
      } while (cursor !== '0')
    } catch (reason) {
      console.error(
        `[ERROR][AuthService -> invalidatePasswordResetTokens]: ${reason}`,
      )
    }
  }

  public async resetPassword(userId: string, password: string): Promise<void> {
    if (managedUser(userId))
      throw new BadRequestException('Use MW Identity to manage this account')
    const hashedPassword = await this.hashPassword(password)

    await this.userService.update(userId, {
      password: hashedPassword,
    })

    await this.logoutAll(userId)
  }

  async getBasicUser(email: string, password: string): Promise<User | null> {
    const user = await this.userService.findOne({ email })

    if (
      user &&
      !managedUser(user.id) &&
      (await this.comparePassword(password, user.password))
    ) {
      return user
    }

    return null
  }

  public async comparePassword(
    password: string,
    hashedPassword: string,
  ): Promise<boolean> {
    return compare(password, hashedPassword)
  }

  private async generateJwtRefreshToken(
    userId: string,
    isSecondFactorAuthenticated = false,
  ) {
    const refreshToken = await this.jwtService.signAsync(
      {
        sub: userId,
        isSecondFactorAuthenticated,
      },
      {
        algorithm: 'HS256',
        expiresIn: JWT_REFRESH_TOKEN_LIFETIME,
        secret: JWT_REFRESH_TOKEN_SECRET,
      },
    )

    await saveRefreshTokenClickhouse(userId, refreshToken)

    return refreshToken
  }

  public async checkRefreshToken(
    userId: string,
    refreshToken: string,
  ): Promise<boolean> {
    const tokens = await findRefreshTokenClickhouse(userId, refreshToken)
    return !_isEmpty(tokens)
  }

  public async generateJwtTokens(
    userId: string,
    isSecondFactorAuthenticated = false,
  ) {
    const accessToken = await this.generateJwtAccessToken(
      userId,
      isSecondFactorAuthenticated,
    )

    let refreshToken = 'NOT_AVAILABLE'

    if (isSecondFactorAuthenticated) {
      refreshToken = await this.generateJwtRefreshToken(
        userId,
        isSecondFactorAuthenticated,
      )
    }

    return { accessToken, refreshToken }
  }

  async logout(userId: string, refreshToken: string) {
    await deleteRefreshTokenClickhouse(userId, refreshToken)
  }

  async logoutAll(userId: string) {
    await deleteAllRefreshTokensClickhouse(userId)
  }

  getOidcConfig() {
    const issuer = this.configService.get<string>('OIDC_ISSUER')
    const discoveryURL = this.configService.get<string>('OIDC_DISCOVERY_URL')
    const clientID = this.configService.get<string>('OIDC_CLIENT_ID')
    const clientSecret = this.configService.get<string>('OIDC_CLIENT_SECRET')
    const base = this.configService.get<string>('BASE_URL')
    if (!issuer || !discoveryURL || !clientID || !clientSecret || !base)
      throw new BadRequestException('Incomplete MW OIDC configuration')
    const u = new URL(issuer)
    const rp = new URL(base)
    if (
      u.protocol !== 'https:' ||
      u.origin !== issuer ||
      rp.protocol !== 'https:' ||
      rp.origin !== base ||
      discoveryURL !== issuer + '/.well-known/openid-configuration'
    )
      throw new BadRequestException(
        'Invalid MW OIDC issuer, discovery or BASE_URL',
      )
    return {
      issuer,
      discoveryURL,
      clientID,
      clientSecret,
      redirectUrl: base + '/socialised',
      // No prompt by default: MW Identity then reuses the user's consent and,
      // with a live Identity session, signs them straight in. select_account
      // makes Identity show its confirm page on every sign-in.
      prompt: this.configService.get<string>('OIDC_PROMPT')?.trim() || '',
      scope: 'openid email profile',
    }
  }

  private async oidcFetch<T>(
    stage: string,
    url: string,
    options: RequestInit = {},
  ): Promise<T> {
    try {
      const response = await fetch(url, {
        ...options,
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      })
      if (response.ok) return (await response.json()) as T
      console.error(`[MW OIDC] ${stage} returned HTTP ${response.status}`)
    } catch (error) {
      console.error(
        `[MW OIDC] ${stage} failed`,
        error instanceof Error ? error.name : 'unknown',
      )
    }
    throw new BadRequestException('OIDC ' + stage + ' failed; check API logs')
  }

  async getOidcDiscovery() {
    const config = this.getOidcConfig()
    const d = await this.oidcFetch<OidcDiscovery>(
      'discovery',
      config.discoveryURL,
    )
    if (
      d?.issuer !== config.issuer ||
      d.authorization_endpoint !== config.issuer + '/oauth/authorize' ||
      d.token_endpoint !== config.issuer + '/oauth/token' ||
      d.jwks_uri !== config.issuer + '/oauth/jwks' ||
      d.userinfo_endpoint !== config.issuer + '/oauth/userinfo' ||
      !supports(d.code_challenge_methods_supported, 'S256') ||
      !supports(d.id_token_signing_alg_values_supported, 'RS256') ||
      !supports(
        d.token_endpoint_auth_methods_supported,
        'client_secret_basic',
      ) ||
      d.authorization_response_iss_parameter_supported !== true
    )
      throw new BadRequestException(
        'OIDC discovery does not match MW Identity contract',
      )
    return d
  }

  async generateOidcAuthUrl(redirectUrl: string, browserBinding: string) {
    const config = this.getOidcConfig()
    if (!validBinding(browserBinding) || redirectUrl !== config.redirectUrl)
      throw new BadRequestException(
        'Invalid OIDC browser binding or redirect URI',
      )
    const discovery = await this.getOidcDiscovery()
    const uuid = generateOIDCState()
    const codeVerifier = randomBytes(32).toString('base64url')
    const nonce = randomBytes(32).toString('base64url')
    const authUrl = new URL(discovery.authorization_endpoint)
    const params = new URLSearchParams({
      client_id: config.clientID,
      response_type: 'code',
      scope: config.scope,
      resource: discovery.userinfo_endpoint,
      redirect_uri: config.redirectUrl,
      state: uuid,
      nonce,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256')
        .update(codeVerifier)
        .digest('base64url'),
    })
    // An empty prompt is not a valid value, so leave the parameter out.
    if (config.prompt) params.set('prompt', config.prompt)
    params.forEach((value, key) => authUrl.searchParams.set(key, value))
    await redis.set(
      getOIDCRedisKey(uuid),
      JSON.stringify({
        codeVerifier,
        nonce,
        redirectUrl,
        issuer: config.issuer,
        binding: bindingHash(browserBinding),
      }),
      'EX',
      REDIS_OIDC_SESSION_TIMEOUT,
    )
    return {
      auth_url: authUrl.toString(),
      uuid,
      expires_in: REDIS_OIDC_SESSION_TIMEOUT * 1000,
    }
  }

  async getIdToken(
    tokenData: OidcTokens,
    discovery: OidcDiscovery,
    nonce: string,
  ): Promise<JWTPayload & { sub: string }> {
    const config = this.getOidcConfig()
    if (
      typeof tokenData?.id_token !== 'string' ||
      !tokenData.id_token ||
      typeof tokenData.access_token !== 'string' ||
      !tokenData.access_token ||
      typeof tokenData.token_type !== 'string' ||
      tokenData.token_type.toLowerCase() !== 'bearer'
    ) {
      throw new OidcCallbackException('invalid_token_response')
    }
    if (!this.oidcJwks || this.oidcJwksUrl !== discovery.jwks_uri) {
      this.oidcJwks = createRemoteJWKSet(new URL(discovery.jwks_uri), {
        timeoutDuration: 10000,
      })
      this.oidcJwksUrl = discovery.jwks_uri
    }
    const { payload, protectedHeader } = await jwtVerify(
      tokenData.id_token,
      this.oidcJwks,
      {
        issuer: config.issuer,
        audience: config.clientID,
        algorithms: ['RS256'],
        requiredClaims: ['iss', 'sub', 'aud', 'exp', 'iat', 'nonce', 'at_hash'],
        clockTolerance: 5,
      },
    )
    const now = Math.floor(Date.now() / 1000)
    const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud]
    const accessHash = createHash('sha256')
      .update(tokenData.access_token)
      .digest()
      .subarray(0, 16)
      .toString('base64url')
    if (!protectedHeader.kid || typeof payload.sub !== 'string' || !payload.sub) {
      throw new OidcCallbackException('invalid_token_identity')
    }
    if (payload.nonce !== nonce) {
      throw new OidcCallbackException('invalid_token_nonce')
    }
    if (
      audiences.length !== 1 ||
      audiences[0] !== config.clientID ||
      (payload.azp !== undefined && payload.azp !== config.clientID)
    ) {
      throw new OidcCallbackException('invalid_token_audience')
    }
    if (
      typeof payload.iat !== 'number' ||
      typeof payload.exp !== 'number' ||
      payload.iat > now + 5 ||
      payload.iat < now - 305 ||
      payload.exp <= payload.iat ||
      payload.exp - payload.iat > 300
    ) {
      throw new OidcCallbackException('invalid_token_times')
    }
    if (payload.at_hash !== accessHash) {
      throw new OidcCallbackException('invalid_access_token_hash')
    }
    return { ...payload, sub: payload.sub }
  }

  async processOidcToken(
    code: string,
    state: string,
    redirectUrl: string,
    responseIssuer: string,
    browserBinding: string,
  ) {
    const config = this.getOidcConfig()
    const key = getOIDCRedisKey(state)
    if (
      !validBinding(browserBinding) ||
      responseIssuer !== config.issuer ||
      redirectUrl !== config.redirectUrl
    )
      throw new OidcCallbackException('invalid_browser_binding')
    const raw = await redis.get(key)
    if (!raw)
      throw new OidcCallbackException('expired_transaction')
    const session = JSON.parse(raw)
    if (
      session.binding !== bindingHash(browserBinding) ||
      session.issuer !== config.issuer ||
      session.redirectUrl !== redirectUrl ||
      !session.nonce ||
      !session.codeVerifier ||
      !(await compareDelete(key, raw))
    )
      throw new OidcCallbackException('invalid_transaction')
    const discovery = await this.getOidcDiscovery()
    const tokenParams = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: config.redirectUrl,
      code_verifier: session.codeVerifier,
    })
    const basic = Buffer.from(
      basicPart(config.clientID) + ':' + basicPart(config.clientSecret),
    ).toString('base64')
    const tokenData = await this.oidcFetch<OidcTokens>(
      'token',
      discovery.token_endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
          Authorization: 'Basic ' + basic,
        },
        body: tokenParams.toString(),
      },
    )
    const idToken = await this.getIdToken(tokenData, discovery, session.nonce)
    const info = await this.oidcFetch<OidcUserInfo>(
      'userinfo',
      discovery.userinfo_endpoint,
      {
        headers: {
          Authorization: 'Bearer ' + tokenData.access_token,
          Accept: 'application/json',
        },
      },
    )
    if (info?.sub !== idToken.sub)
      throw new OidcCallbackException('invalid_userinfo_subject')
    const user = await this.getOrCreateOidcUser(
      config.issuer,
      idToken.sub,
      info,
    )
    // The role is released by the profile scope and refreshed at every sign-in.
    await this.userService.setMwRole(
      user.id,
      info.mw_role === 'admin' ? 'admin' : 'user',
    )
    await redis.set(
      key,
      JSON.stringify({ id: user.id, binding: session.binding }),
      'EX',
      REDIS_OIDC_SESSION_TIMEOUT,
    )
  }

  async processHash(state: string, browserBinding: string) {
    if (!validBinding(browserBinding))
      throw new BadRequestException('Missing OIDC browser binding')
    const key = getOIDCRedisKey(state)
    const raw = await redis.get(key)
    if (!raw) throw new ConflictException('Authentication is not complete')
    const payload = JSON.parse(raw)
    if (
      payload.binding !== bindingHash(browserBinding) ||
      !payload.id ||
      !(await compareDelete(key, raw))
    )
      throw new ConflictException(
        'Authentication is not complete or has been consumed',
      )
    return payload
  }

  async authenticateOidc(state: string, browserBinding: string) {
    const { id } = await this.processHash(state, browserBinding)

    try {
      const user = await this.userService.findOne({ id })

      if (!user) {
        throw new BadRequestException('Invalid user ID')
      }

      const is2FAAuthenticated = !user.isTwoFactorAuthenticationEnabled
      const tokens = await this.generateJwtTokens(id, is2FAAuthenticated)

      return {
        ...tokens,
        user: this.userService.omitSensitiveData(user),
      }
    } catch (error) {
      console.error(`[ERROR][AuthService -> authenticateOidc]: ${error}`)
      throw new InternalServerErrorException(error)
    }
  }
}
