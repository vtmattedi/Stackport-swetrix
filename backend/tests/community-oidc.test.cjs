const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { test } = require('node:test')
const { exportJWK, generateKeyPair, SignJWT } = require('jose')
const ts = require('typescript')

require.extensions['.ts'] = (module, filename) => {
  const { outputText } = ts.transpileModule(readFileSync(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2023,
      experimentalDecorators: true,
      esModuleInterop: true,
    },
  })
  module._compile(outputText, filename)
}

const issuer = 'https://identity.example.test'
const clientId = 'analytics'
const secret = 'test-client-secret'
const baseUrl = 'https://analytics.example.test'
const callback = `${baseUrl}/socialised`
const browser = 'a'.repeat(43)
const browserFromOtherSession = 'b'.repeat(43)
const accessToken = 'provider-access-token'
const digest = (value) => createHash('sha256').update(value).digest()
const sessions = new Map()
const users = new Map()
const roles = new Map()
const redis = {
  async set(key, value, _unit, _expiry, condition) {
    if (condition === 'NX' && sessions.has(key)) return null
    sessions.set(key, value)
    return 'OK'
  },
  async get(key) {
    return sessions.get(key) ?? null
  },
  async eval(_script, _keys, key, value) {
    return Number(sessions.get(key) === value && sessions.delete(key))
  },
}

const constants = require.resolve('../apps/community/src/common/constants.ts')
require.cache[constants] = {
  exports: {
    redis,
    REDIS_OIDC_SESSION_KEY: 'oidc',
    JWT_ACCESS_TOKEN_LIFETIME: '5m',
    JWT_ACCESS_TOKEN_SECRET: 'fixture-access-secret',
    JWT_REFRESH_TOKEN_LIFETIME: '1d',
    JWT_REFRESH_TOKEN_SECRET: 'fixture-refresh-secret',
  },
}
const utils = require.resolve('../apps/community/src/common/utils.ts')
require.cache[utils] = { exports: { async saveRefreshTokenClickhouse() {} } }
const { AuthService } = require('../apps/community/src/auth/auth.service.ts')

test('MW Identity completes Code + PKCE and reuses the local subject account', async (t) => {
  const config = new Map(
    Object.entries({
      BASE_URL: baseUrl,
      OIDC_ISSUER: issuer,
      OIDC_DISCOVERY_URL: `${issuer}/.well-known/openid-configuration`,
      OIDC_CLIENT_ID: clientId,
      OIDC_CLIENT_SECRET: secret,
      OIDC_ALLOW_PROVISIONING: 'true',
    }),
  )
  const service = new AuthService(
    config,
    {
      async signAsync({ sub }) {
        return `session:${sub}`
      },
    },
    {
      async count() {
        return users.size
      },
      async findOne({ id }) {
        return users.get(id)
      },
      async hasEmailIgnoringCase(email) {
        return [...users.values()].some(
          (user) => user.email.toLowerCase() === email.toLowerCase(),
        )
      },
      async create({ email }, id) {
        const user = { id, email }
        users.set(id, user)
        return user
      },
      async setMwRole(userId, role) {
        roles.set(userId, role)
      },
      omitSensitiveData(user) {
        return user
      },
    },
  )
  users.set('local', { id: 'local', email: 'Existing@Example.test' })
  t.mock.method(service, 'hashPassword', async () => 'test-password-hash')

  const { privateKey, publicKey } = await generateKeyPair('RS256')
  const key = { ...(await exportJWK(publicKey)), kid: 'fixture-key' }
  const discovery = {
    issuer,
    authorization_endpoint: `${issuer}/oauth/authorize`,
    token_endpoint: `${issuer}/oauth/token`,
    jwks_uri: `${issuer}/oauth/jwks`,
    userinfo_endpoint: `${issuer}/oauth/userinfo`,
    code_challenge_methods_supported: ['S256'],
    id_token_signing_alg_values_supported: ['RS256'],
    token_endpoint_auth_methods_supported: ['client_secret_basic'],
    authorization_response_iss_parameter_supported: true,
  }

  let authorization
  let subject = 'mw-subject'
  let email = 'Person@Example.test'
  let verified = true
  let mwRole
  let signedNonce
  let tokenRequests = 0
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    switch (String(input)) {
      case config.get('OIDC_DISCOVERY_URL'):
        return Response.json(discovery)
      case discovery.jwks_uri:
        return Response.json({ keys: [key] })
      case discovery.token_endpoint: {
        tokenRequests++
        const body = new URLSearchParams(options.body)
        assert.equal(
          options.headers.Authorization,
          `Basic ${Buffer.from(`${clientId}:${secret}`).toString('base64')}`,
        )
        assert.equal(body.get('redirect_uri'), callback)
        assert.equal(
          digest(body.get('code_verifier')).toString('base64url'),
          authorization.get('code_challenge'),
        )
        const idToken = await new SignJWT({
          nonce: signedNonce ?? authorization.get('nonce'),
          at_hash: digest(accessToken).subarray(0, 16).toString('base64url'),
        })
          .setProtectedHeader({ alg: 'RS256', kid: key.kid })
          .setIssuer(issuer)
          .setAudience(clientId)
          .setSubject(subject)
          .setIssuedAt()
          .setExpirationTime('5m')
          .sign(privateKey)
        return Response.json({
          access_token: accessToken,
          id_token: idToken,
          token_type: 'Bearer',
        })
      }
      case discovery.userinfo_endpoint:
        assert.equal(options.headers.Authorization, `Bearer ${accessToken}`)
        return Response.json({
          sub: subject,
          email,
          email_verified: verified,
          mw_role: mwRole,
        })
      default:
        assert.fail(`Unexpected fixture request to ${String(input)}`)
    }
  })

  const start = async () => {
    const result = await service.generateOidcAuthUrl(callback, browser)
    const url = new URL(result.auth_url)
    authorization = url.searchParams
    assert.equal(
      `${url.origin}${url.pathname}`,
      discovery.authorization_endpoint,
    )
    assert.equal(authorization.get('scope'), 'openid email profile')
    assert.equal(authorization.get('resource'), discovery.userinfo_endpoint)
    assert.equal(authorization.get('code_challenge_method'), 'S256')
    return result.uuid
  }
  const complete = (state, binding = browser, responseIssuer = issuer) =>
    service.processOidcToken(
      'test-code',
      state,
      callback,
      responseIssuer,
      binding,
    )

  const state = await start()
  await assert.rejects(
    complete(state, browser, 'https://other.example.test'),
    /issuer/,
  )
  await assert.rejects(complete(state, browserFromOtherSession), /transaction/)
  assert.equal(tokenRequests, 0)
  await complete(state)
  await assert.rejects(complete(state), /transaction/)
  const result = await service.authenticateOidc(state, browser)
  assert.equal(result.user.email, 'person@example.test')
  assert.equal(result.accessToken, `session:${result.user.id}`)
  await assert.rejects(service.authenticateOidc(state, browser), /not complete/)

  // The role defaults to a normal user, follows mw_role=admin, and is
  // refreshed (so a demotion applies) on the next sign-in.
  assert.equal(roles.get(result.user.id), 'user')
  mwRole = 'admin'
  await complete(await start())
  assert.equal(roles.get(result.user.id), 'admin')
  mwRole = 'internal'
  await complete(await start())
  assert.equal(roles.get(result.user.id), 'user')
  mwRole = undefined

  config.set('OIDC_ALLOW_PROVISIONING', 'false')
  email = 'updated@example.test'
  const returningState = await start()
  await complete(returningState)
  assert.equal(
    (await service.authenticateOidc(returningState, browser)).user.id,
    result.user.id,
  )

  config.set('OIDC_ALLOW_PROVISIONING', 'true')
  subject = 'another-mw-subject'
  email = 'existing@example.test'
  await assert.rejects(complete(await start()), /different local account/)
  verified = false
  await assert.rejects(complete(await start()), /verified email/)
  config.set('OIDC_ALLOW_UNVERIFIED_EMAIL', 'true')
  const unverifiedState = await start()
  await complete(unverifiedState)
  const unverified = (await service.authenticateOidc(unverifiedState, browser)).user
  assert.equal(unverified.email, `${unverified.id}@mw-identity.invalid`)
  assert.equal(users.get('local').email, 'Existing@Example.test')

  const unverifiedReturn = await start()
  await complete(unverifiedReturn)
  assert.equal((await service.authenticateOidc(unverifiedReturn, browser)).user.id, unverified.id)

  config.set('OIDC_ALLOW_UNVERIFIED_EMAIL', 'false')
  await assert.rejects(complete(await start()), /verified email/)
  verified = true
  email = 'verified-later@example.test'
  const verifiedReturn = await start()
  await complete(verifiedReturn)
  assert.equal((await service.authenticateOidc(verifiedReturn, browser)).user.id, unverified.id)

  subject = 'different-mw-subject'
  email = 'new@example.test'
  signedNonce = 'different-transaction'
  await assert.rejects(complete(await start()), /Invalid MW ID token claims/)
  assert.equal(users.size, 3)
})
