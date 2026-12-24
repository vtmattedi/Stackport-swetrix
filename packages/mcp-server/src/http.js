import { createServer as createHttpServer } from 'node:http'
import { toNodeHandler } from '@modelcontextprotocol/node'
import {
  createMcpHandler,
  localhostAllowedHostnames,
  validateHostHeader,
  validateOriginHeader,
} from '@modelcontextprotocol/server'
import { createApi } from './api.js'
import { createServer } from './server.js'

const maxRequestBodySize = 64 * 1024
// swx_ are API keys; swo_ are OAuth access tokens.
const bearer = /^Bearer (sw[xo]_[a-f\d]{64})$/i

const SCOPE_CACHE_MS = 30_000

export function httpServer({
  baseUrl,
  publicUrl,
  allowedHosts = localhostAllowedHostnames(),
  enableWrites = false,
  fetchImpl,
}) {
  // What each credential may do, asked of the API at most every 30 s.
  const known = new Map()
  async function credentialInfo(key) {
    const cached = known.get(key)
    if (cached && cached.until > Date.now()) return cached
    let result = { status: 0, scopes: null }
    try {
      const api = createApi(baseUrl, key, fetchImpl)
      const info = await api.request('/v1/oauth/token-info')
      if (Array.isArray(info?.scopes)) result = { status: 200, scopes: info.scopes }
    } catch (error) {
      // Only a definite 401 is treated as a bad credential. Other failures
      // (an older API, an outage) fall back to offering every tool.
      if (/HTTP 401/.test(error?.message)) result = { status: 401, scopes: null }
    }
    if (known.size > 500) known.clear()
    known.set(key, { ...result, until: Date.now() + SCOPE_CACHE_MS })
    return known.get(key)
  }

  const handler = createMcpHandler(
    async ({ requestInfo }) => {
      const [, key] = bearer.exec(requestInfo.headers.get('authorization'))
      const { scopes } = await credentialInfo(key)
      return createServer(createApi(baseUrl, key, fetchImpl), {
        enableWrites,
        scopes,
      })
    },
    { maxRequestBodySize, maxSubscriptions: 0 },
  )
  const serve = toNodeHandler(
    {
      async fetch(request) {
        const response = await handler.fetch(request)
        response.headers.set('cache-control', 'no-store')
        return response
      },
    },
    { maxRequestBodySize },
  )

  const resourceMetadata = publicUrl
    ? `${publicUrl.replace(/\/+$/, '')}/.well-known/oauth-protected-resource/mcp`
    : undefined
  const challenge = (error) =>
    [
      'Bearer realm="MW Analytics MCP"',
      resourceMetadata && `resource_metadata="${resourceMetadata}"`,
      error && `error="${error}"`,
    ]
      .filter(Boolean)
      .join(', ')

  const server = createHttpServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    if (req.url !== '/mcp') return res.writeHead(404).end()
    if (
      !validateHostHeader(req.headers.host, allowedHosts).ok ||
      !validateOriginHeader(req.headers.origin, allowedHosts).ok
    ) {
      return res.writeHead(403).end('Untrusted host or origin.')
    }
    if (!bearer.test(req.headers.authorization || '')) {
      return res
        .writeHead(401, { 'WWW-Authenticate': challenge() })
        .end(
          'Sign in through OAuth, or supply a scoped Swetrix API key starting with swx_ as a bearer credential.',
        )
    }
    const [, key] = bearer.exec(req.headers.authorization)
    // An expired or revoked token must fail here so the client refreshes it.
    if ((await credentialInfo(key)).status === 401) {
      return res
        .writeHead(401, { 'WWW-Authenticate': challenge('invalid_token') })
        .end('The credential is invalid, expired or revoked.')
    }
    return serve(req, res)
  })
  server.on('close', () => handler.close())
  return server
}
