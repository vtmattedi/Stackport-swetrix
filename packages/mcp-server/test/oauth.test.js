import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import {
  Client,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client'
import { httpServer } from '../src/http.js'

const oauthToken = 'swo_' + 'c'.repeat(64)
const revoked = 'swo_' + 'd'.repeat(64)
const readOnly = 'swo_' + 'e'.repeat(64)

function api(scopesByKey) {
  const calls = []
  return {
    calls,
    async fetchImpl(url, { headers }) {
      calls.push(url.pathname)
      const key = headers['x-api-key']
      if (url.pathname.endsWith('/oauth/token-info')) {
        if (key === revoked)
          return Response.json({ message: 'Unauthorized' }, { status: 401 })
        return Response.json({ scopes: scopesByKey[key], allProjects: true })
      }
      return Response.json({})
    },
  }
}

async function start(t, scopesByKey, options = {}) {
  const fake = api(scopesByKey)
  const server = httpServer({
    baseUrl: 'https://analytics.example/api',
    publicUrl: 'https://analytics.example',
    enableWrites: true,
    fetchImpl: fake.fetchImpl,
    ...options,
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  return {
    ...fake,
    endpoint: new URL(`http://127.0.0.1:${server.address().port}/mcp`),
  }
}

async function tools(endpoint, key) {
  const session = new Client({ name: 'test', version: '1' })
  await session.connect(
    new StreamableHTTPClientTransport(endpoint, {
      requestInit: { headers: { authorization: `Bearer ${key}` } },
    }),
  )
  try {
    return (await session.listTools()).tools.map((tool) => tool.name)
  } finally {
    await session.close()
  }
}

test('an unauthenticated request points the client to the OAuth metadata', async (t) => {
  const { endpoint } = await start(t, {})
  const response = await fetch(endpoint)
  assert.equal(response.status, 401)
  assert.match(
    response.headers.get('www-authenticate'),
    /resource_metadata="https:\/\/analytics\.example\/\.well-known\/oauth-protected-resource\/mcp"/,
  )
})

test('a revoked or expired OAuth token gets a 401 the client can refresh from', async (t) => {
  const { endpoint } = await start(t, {})
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${revoked}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: '{}',
  })
  assert.equal(response.status, 401)
  assert.match(response.headers.get('www-authenticate'), /error="invalid_token"/)
})

test('tools follow the scopes the user granted', async (t) => {
  const { endpoint } = await start(t, {
    [readOnly]: ['analytics:read', 'projects:read', 'groups:read'],
    [oauthToken]: ['analytics:read', 'groups:read', 'groups:write', 'annotations:write'],
  })
  const limited = await tools(endpoint, readOnly)
  assert.ok(limited.includes('get_stats_summary'))
  assert.ok(limited.includes('list_projects'))
  assert.ok(limited.includes('list_groups'))
  assert.ok(!limited.includes('create_group'))
  assert.ok(!limited.includes('create_annotation'))
  assert.ok(!limited.includes('list_errors'))

  const manager = await tools(endpoint, oauthToken)
  assert.ok(manager.includes('create_group'))
  assert.ok(manager.includes('delete_group'))
  assert.ok(manager.includes('assign_project_to_group'))
  assert.ok(manager.includes('create_annotation'))
  assert.ok(!manager.includes('create_funnel'))
})

test('an API without token-info still serves every tool', async (t) => {
  const { endpoint } = await start(t, {}, {
    async fetchImpl() {
      return Response.json({ message: 'Not found' }, { status: 404 })
    },
  })
  const all = await tools(endpoint, 'swx_' + 'f'.repeat(64))
  assert.ok(all.includes('list_groups'))
  assert.ok(all.includes('create_group'))
})
