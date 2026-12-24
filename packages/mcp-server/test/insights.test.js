import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import {
  Client,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client'
import { diffRows, findAnomalies, previousWindow, registerAnalysisTools } from '../src/analysis.js'
import { httpServer } from '../src/http.js'
import { registerInsightTools } from '../src/insights.js'
import { registerManageTools } from '../src/manage.js'
import { TOOL_SCOPES } from '../src/scopes.js'
import { registerStatsTools } from '../src/stats.js'

const projectId = 'AbC123xYz789'
const signal = new AbortController().signal
const everyScope = [...new Set(Object.values(TOOL_SCOPES).flat())]

function registry(register, request) {
  const definitions = new Map()
  register((name, _description, schema, handler) => definitions.set(name, { schema, handler }), { request })
  return (name, args = {}) => {
    const { schema, handler } = definitions.get(name)
    return handler(schema.parse(args), { signal })
  }
}

const echo = async (path, options = {}) => ({ path, ...options })

test('every tool the server can offer has a scope entry and a JSON input schema', async (t) => {
  const server = httpServer({
    baseUrl: 'https://analytics.example/api',
    enableWrites: true,
    async fetchImpl(url) {
      if (url.pathname.endsWith('/oauth/token-info'))
        return Response.json({ scopes: everyScope, allProjects: true })
      return Response.json({})
    },
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const session = new Client({ name: 'test', version: '1' })
  await session.connect(
    new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${server.address().port}/mcp`), {
      requestInit: { headers: { authorization: `Bearer swo_${'a'.repeat(64)}` } },
    }),
  )
  t.after(() => session.close())
  const { tools } = await session.listTools()
  assert.equal(tools.length, Object.keys(TOOL_SCOPES).length)
  for (const tool of tools) {
    assert.ok(TOOL_SCOPES[tool.name], `${tool.name} has no scope entry`)
    assert.equal(tool.inputSchema.type, 'object', `${tool.name} input schema`)
  }
})

test('a read-only grant hides change tools and the replay-gated session tools', async (t) => {
  const readScopes = ['analytics:read', 'events:read', 'errors:read', 'goals:read', 'flags:read', 'projects:read', 'funnels:read', 'annotations:read', 'groups:read']
  const server = httpServer({
    baseUrl: 'https://analytics.example/api',
    enableWrites: true,
    async fetchImpl(url) {
      if (url.pathname.endsWith('/oauth/token-info')) return Response.json({ scopes: readScopes })
      return Response.json({})
    },
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const session = new Client({ name: 'test', version: '1' })
  await session.connect(
    new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${server.address().port}/mcp`), {
      requestInit: { headers: { authorization: `Bearer swo_${'b'.repeat(64)}` } },
    }),
  )
  t.after(() => session.close())
  const names = (await session.listTools()).tools.map((tool) => tool.name)
  for (const name of ['get_goal_stats', 'list_feature_flags', 'get_error', 'list_profiles', 'compare_breakdown', 'get_weekly_digest'])
    assert.ok(names.includes(name), name)
  for (const name of ['list_sessions', 'get_session', 'list_goal_sessions', 'set_error_status', 'update_project', 'delete_funnel', 'annotate_deploy'])
    assert.ok(!names.includes(name), name)
})

test('insight tools call the right endpoints with a default period', async () => {
  const call = registry(registerInsightTools, echo)
  assert.deepEqual(await call('get_goal_stats', { projectId, goalId: 'g-1' }), {
    path: '/v1/goal/g-1/stats',
    query: { period: '7d', from: undefined },
    signal,
  })
  assert.equal((await call('get_error', { projectId, errorId: 'abc' })).path, `/v2/projects/${projectId}/errors/abc`)
  assert.deepEqual((await call('get_user_journeys', { projectId, steps: 4 })).query, { pid: projectId, period: '7d', from: undefined, steps: 4 })
  assert.equal((await call('get_profile', { projectId, profileId: 'usr/1' })).path, `/v2/projects/${projectId}/profiles/usr%2F1`)
  const metrics = [{ customEventName: 'order', metricKey: 'total', metaValueType: 'float' }]
  assert.equal((await call('get_custom_metrics', { projectId, metrics })).query.metrics, JSON.stringify(metrics))
  assert.throws(() => call('get_feature_flag', { flagId: '../x' }))
  assert.throws(() => call('get_bot_stats', { projectId, period: '1d' }))
})

test('the projects overview falls back to every accessible project', async () => {
  const calls = []
  const call = registry(registerInsightTools, async (path, options) => {
    calls.push({ path, ...options })
    if (path === '/v1/project/directory') return { results: [{ id: projectId }, { id: 'ZzZ123xYz789' }], total: 2 }
    return { ok: true }
  })
  await call('get_projects_overview', {})
  assert.deepEqual(JSON.parse(calls[1].query.pids), [projectId, 'ZzZ123xYz789'])
})

test('change tools send the expected bodies and destructive ones need confirm', async () => {
  const calls = []
  const call = registry(registerManageTools, async (path, options) => {
    calls.push({ path, ...options })
    return { id: projectId, name: 'New', active: true, secret: 'x' }
  })
  await call('set_error_status', { projectId, errorIds: ['e1', 'e2'], status: 'resolved' })
  assert.deepEqual(calls.at(-1).body, { pid: projectId, eids: '["e1","e2"]', status: 'resolved' })
  await call('set_error_status', { projectId, errorIds: ['e1'], status: 'active' })
  assert.deepEqual(calls.at(-1).body, { pid: projectId, eid: 'e1', status: 'active' })
  assert.throws(() => call('delete_funnel', { projectId, funnelId: 'f1' }))
  await call('delete_funnel', { projectId, funnelId: 'f1', confirm: true })
  assert.equal(calls.at(-1).path, `/v1/project/funnel/f1/${projectId}`)
  assert.throws(() => call('update_project', { projectId }))
  assert.deepEqual(await call('update_project', { projectId, name: 'New' }), { id: projectId, name: 'New', active: true })
})

test('previousWindow returns the equal-length window just before', () => {
  assert.deepEqual(previousWindow('2026-12-17T00:00:00Z', '2026-12-23T23:59:59Z'), {
    from: '2026-12-10T00:00:00Z',
    to: '2026-12-16T23:59:59Z',
  })
})

test('diffRows ranks movers and keeps values that disappeared', () => {
  const rows = diffRows(
    [{ value: '/a', visitors: 50 }, { value: '/b', visitors: 10 }],
    [{ value: '/a', visitors: 20 }, { value: '/c', visitors: 15 }],
    'visitors',
  )
  assert.deepEqual(rows.map((row) => [row.value, row.change]), [['/a', 30], ['/c', -15], ['/b', 10]])
  assert.equal(rows[0].changePct, 150)
  assert.equal(rows[2].changePct, null)
})

test('findAnomalies flags a spike and ignores small wobbles', () => {
  const points = [100, 102, 98, 101, 99, 100, 103, 400, 101].map((value, i) => ({ timestamp: `d${i}`, value }))
  const flagged = findAnomalies(points)
  assert.equal(flagged.length, 1)
  assert.equal(flagged[0].timestamp, 'd7')
  assert.equal(flagged[0].direction, 'spike')
})

test('compare_breakdown queries the previous window from the response metadata', async () => {
  const calls = []
  const call = registry(registerAnalysisTools, async (path, options) => {
    calls.push(options.query)
    return calls.length === 1
      ? { data: [{ value: '/a', visitors: 9 }], meta: { from: '2026-12-17T00:00:00Z', to: '2026-12-23T23:59:59Z' } }
      : { data: [{ value: '/a', visitors: 3 }], meta: {} }
  })
  const result = await call('compare_breakdown', { projectId, dimension: 'page', metric: 'visitors' })
  assert.equal(calls[1].from, '2026-12-10T00:00:00Z')
  assert.equal(calls[1].period, undefined)
  assert.deepEqual(result.gainers, [{ value: '/a', current: 9, previous: 3, change: 6, changePct: 200 }])
})

test('get_conversion_rate divides converting sessions by all sessions', async () => {
  const call = registry(registerAnalysisTools, async (path, { query }) =>
    query.filters
      ? { data: [{ value: 'desktop', sessions: 5 }, { value: 'mobile', sessions: 5 }] }
      : { data: [{ value: 'desktop', sessions: 50 }, { value: 'mobile', sessions: 150 }] },
  )
  const overall = await call('get_conversion_rate', { projectId, event: 'signup' })
  assert.deepEqual(overall, { event: 'signup', convertedSessions: 10, sessions: 200, conversionRate: 5 })
  const split = await call('get_conversion_rate', { projectId, page: '/thanks', dimension: 'device' })
  assert.equal(split.rows[0].conversionRate, 10)
})

test('get_stats_breakdown adds each row’s share of the period total', async () => {
  const call = registry(registerStatsTools, async (path) =>
    path.endsWith('/summary')
      ? { data: { current: { visitors: 200 } } }
      : { data: [{ value: 'BR', visitors: 50 }], meta: { metrics: ['visitors'] } },
  )
  const result = await call('get_stats_breakdown', { projectId, dimension: 'country', includeShare: true })
  assert.equal(result.data[0].share_visitors, 25)
})

test('the weekly digest only breaks down by dimensions the API allows on breakdowns', async () => {
  const dimensions = []
  const call = registry(registerAnalysisTools, async (path, { query }) => {
    if (path.endsWith('/breakdown')) dimensions.push(query.dimension)
    return { data: [], meta: { from: '2026-12-17T00:00:00Z', to: '2026-12-23T23:59:59Z' } }
  })
  await call('get_weekly_digest', { projectId })
  // referrer_name and event are filter-only in the v2 registry
  assert.ok(!dimensions.includes('referrer_name'))
  assert.ok(dimensions.includes('referrer'))
})
