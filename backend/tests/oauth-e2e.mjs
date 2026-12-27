// End-to-end check of the OAuth server and the MCP endpoint against a running
// stack (docker-compose.stackport.yml with a gateway reachable at BASE).
//
//   BASE=http://localhost:8088 node tests/oauth-e2e.mjs
//
// It registers throwaway users and projects, so run it against a test stack.
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'

const BASE = process.env.BASE || 'http://localhost:8088'
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback'
const stamp = Date.now()
let step = 0
const ok = (message) => console.log(`ok ${++step} - ${message}`)

async function call(path, { method = 'GET', body, token, form, headers = {} } = {}) {
  const response = await fetch(BASE + path, {
    method,
    redirect: 'manual',
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : form ? new URLSearchParams(form) : undefined,
  })
  const text = await response.text()
  let json
  try {
    json = JSON.parse(text)
  } catch {}
  return { status: response.status, json, text, headers: response.headers }
}

async function signIn(email) {
  const password = 'Test-pass-123456'
  await call('/backend/v1/auth/register', {
    method: 'POST',
    body: { email, password, checkIfLeaked: false },
  })
  const result = await call('/backend/v1/auth/login', {
    method: 'POST',
    body: { email, password },
  })
  assert.equal(result.status, 200, result.text)
  return { token: result.json.accessToken, id: result.json.user.id }
}

const verifier = randomBytes(40).toString('base64url')
const challenge = createHash('sha256').update(verifier).digest('base64url')

async function connect(user, scopes, restriction = { type: 'all' }) {
  const registered = await call('/oauth/register', {
    method: 'POST',
    body: { client_name: 'E2E client', redirect_uris: [REDIRECT] },
  })
  assert.equal(registered.status, 201, registered.text)
  const clientId = registered.json.client_id
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: REDIRECT,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: 'st',
    scope: scopes.join(' '),
  })
  const authorize = await call(`/oauth/authorize?${params}`)
  assert.equal(authorize.status, 302, authorize.text)
  const requestId = new URL(authorize.headers.get('location'), BASE).searchParams.get('request')
  assert.ok(requestId, 'authorize redirected to the consent page')
  const described = await call(`/backend/oauth/request/${requestId}`, { token: user.token })
  assert.equal(described.status, 200, described.text)
  const decision = await call(`/backend/oauth/request/${requestId}/decision`, {
    method: 'POST',
    token: user.token,
    body: { approve: true, scopes, restriction },
  })
  if (decision.status !== 200) return { decision, described }
  const redirect = new URL(decision.json.redirectTo)
  assert.equal(redirect.searchParams.get('state'), 'st')
  const tokens = await call('/oauth/token', {
    method: 'POST',
    form: {
      grant_type: 'authorization_code',
      client_id: clientId,
      code: redirect.searchParams.get('code'),
      code_verifier: verifier,
      redirect_uri: REDIRECT,
    },
  })
  assert.equal(tokens.status, 200, tokens.text)
  return { clientId, tokens: tokens.json, described: described.json, decision }
}

async function mcp(token, method, params, id = 1) {
  const response = await fetch(`${BASE}/mcp`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  })
  const text = await response.text()
  const data = text.match(/data: (.*)/)?.[1]
  return { status: response.status, headers: response.headers, body: data ? JSON.parse(data) : text }
}
const tool = async (token, name, args = {}) => {
  const { body } = await mcp(token, 'tools/call', { name, arguments: args })
  const result = body.result
  return { error: result?.isError, data: result?.content?.[0]?.text && JSON.parse(result.content[0].text.startsWith('{') || result.content[0].text.startsWith('[') ? result.content[0].text : 'null'), text: result?.content?.[0]?.text }
}

// ---------------------------------------------------------------- discovery
const meta = await call('/.well-known/oauth-authorization-server')
assert.equal(meta.status, 200, meta.text)
assert.deepEqual(meta.json.code_challenge_methods_supported, ['S256'])
assert.match(meta.json.registration_endpoint, /\/oauth\/register$/)
const resource = await call('/.well-known/oauth-protected-resource/mcp')
assert.equal(resource.status, 200)
assert.match(resource.json.resource, /\/mcp$/)
ok('discovery metadata is served')

const noAuth = await mcp('swo_' + '0'.repeat(64), 'tools/list', {})
assert.equal(noAuth.status, 401)
assert.match(noAuth.headers.get('www-authenticate'), /resource_metadata=/)
ok('an unknown OAuth token is a 401 that points at the metadata')

const badRedirect = await call('/oauth/register', {
  method: 'POST',
  body: { redirect_uris: ['http://evil.example/cb'] },
})
assert.equal(badRedirect.status, 400)
ok('a non-https, non-loopback redirect URI cannot be registered')

// ------------------------------------------------------------------- setup
const ADMIN = process.env.ADMIN_EMAIL || 'admin@example.com'
const admin = await signIn(ADMIN)
const member = await signIn(`member-${stamp}@example.com`)
const projectName = `E2E ${stamp}`
const created = await call('/backend/project', {
  method: 'POST',
  token: admin.token,
  body: { name: projectName },
})
assert.ok([200, 201].includes(created.status), created.text)
const projectId = created.json.id
const other = await call('/backend/project', {
  method: 'POST',
  token: admin.token,
  body: { name: `E2E other ${stamp}` },
})
const otherId = other.json.id
ok(`admin can create projects (${projectId}, ${otherId})`)

const adminInfo = await call('/backend/v1/oauth/token-info', { token: admin.token })
// token-info answers for the session too (it describes what the credential may do)
assert.equal(adminInfo.json?.isAdmin, true, 'ADMIN_USER_IDS must include the admin (see test.env)')
ok('the admin account is an administrator')

// ------------------------------------------------------------ 1. read grant
const READ = ['analytics:read', 'events:read', 'errors:read', 'goals:read', 'flags:read', 'projects:read', 'funnels:read', 'annotations:read', 'groups:read', 'replays:read']
const read = await connect(admin, READ)
const readTools = (await mcp(read.tokens.access_token, 'tools/list', {})).body.result.tools.map((t) => t.name)
assert.ok(readTools.includes('list_projects') && readTools.includes('list_groups') && readTools.includes('list_goals'))
assert.ok(!readTools.includes('create_group') && !readTools.includes('create_annotation'), 'write tools are hidden from a read-only grant')
assert.ok(readTools.includes('list_sessions') && readTools.includes('compare_breakdown') && !readTools.includes('set_error_status'), 'the read grant includes session and analysis tools, not error changes')
ok('a read-only grant is offered read tools only')

const listed = await tool(read.tokens.access_token, 'list_projects', { take: 50 })
assert.ok(!listed.error, listed.text)
assert.ok(listed.data.results.some((p) => p.id === projectId), 'list_projects finds the project (directory route)')
ok('list_projects works (was issue #1)')
const got = await tool(read.tokens.access_token, 'get_project', { projectId })
assert.ok(!got.error && got.data.id === projectId, got.text)
ok('get_project works (was issue #1)')
const goals = await tool(read.tokens.access_token, 'list_goals', { projectId })
assert.ok(!goals.error, goals.text)
ok('list_goals works (v1 alias)')
const summary = await tool(read.tokens.access_token, 'get_stats_summary', { projectId, period: '7d' })
assert.ok(!summary.error, summary.text)
ok('stats tools work with an OAuth token')
const denied = await call('/backend/v1/project-group', { method: 'POST', body: { name: 'nope' }, headers: { 'x-api-key': read.tokens.access_token } })
assert.equal(denied.status, 403)
ok('the API refuses a write the grant does not include')

// ------------------------------------------------------ 2. manage grant
const MANAGE = [...READ, 'groups:write', 'projects:write', 'annotations:write']
const manage = await connect(admin, MANAGE)
const T = manage.tokens.access_token
const made = await tool(T, 'create_group', { name: `E2E group ${stamp}` })
assert.ok(!made.error && made.data.id, made.text)
const groupId = made.data.id
await tool(T, 'rename_group', { groupId, name: `E2E renamed ${stamp}` })
const assigned = await tool(T, 'assign_project_to_group', { groupId, projectId })
assert.ok(!assigned.error, assigned.text)
const added = await tool(T, 'add_group_member', { groupId, email: `member-${stamp}@example.com`, role: 'viewer' })
assert.ok(!added.error, added.text)
const groups = await tool(T, 'list_groups')
const group = groups.data.find((g) => g.id === groupId)
assert.ok(group && group.name.startsWith('E2E renamed') && group.projectIds.includes(projectId) && group.members.length === 1, groups.text)
ok('group tools: create, rename, assign project, add member, list')
const annotation = await tool(T, 'create_annotation', { idempotencyKey: `e2e-${stamp}`, projectId, date: '2026-12-01', text: 'e2e note' })
assert.ok(!annotation.error, annotation.text)
ok('write tool create_annotation works with annotations:write')

// ------------------------------------------------------ 3. restricted grant
const narrow = await connect(admin, READ, { type: 'projects', projectIds: [projectId] })
const narrowList = await tool(narrow.tokens.access_token, 'list_projects', { take: 50 })
assert.deepEqual(narrowList.data.results.map((p) => p.id), [projectId])
const narrowOther = await tool(narrow.tokens.access_token, 'get_stats_summary', { projectId: otherId, period: '7d' })
assert.ok(narrowOther.error, 'a project outside the grant is refused')
ok('a grant limited to one project sees only that project')
const viaGroup = await connect(admin, READ, { type: 'group', groupId })
const groupList = await tool(viaGroup.tokens.access_token, 'list_projects', { take: 50 })
assert.deepEqual(groupList.data.results.map((p) => p.id), [projectId])
ok('a grant limited to a group sees only that group’s projects')

// -------------------------------------------------- 4. non-administrator
const memberGrant = await connect(member, [...READ, 'groups:write', 'projects:write'])
assert.ok(!memberGrant.tokens.scope.includes('groups:write') && !memberGrant.tokens.scope.includes('projects:write'), memberGrant.tokens.scope)
const memberList = await tool(memberGrant.tokens.access_token, 'list_projects', { take: 50 })
assert.ok(memberList.data.results.some((p) => p.id === projectId), 'a group member sees the group’s project')
assert.ok(!memberList.data.results.some((p) => p.id === otherId), 'and nothing else')
ok('a regular user cannot grant administrator scopes, and sees only what is shared with them')
assert.equal(memberGrant.described.isAdmin, false)

// ------------------------------------- 4b. a directly shared project, viewer
const client = await signIn(`client-${stamp}@example.com`)
const shared = await call(`/backend/project/${otherId}/share`, {
  method: 'POST',
  token: admin.token,
  body: { email: `client-${stamp}@example.com`, role: 'viewer' },
})
assert.equal(shared.status, 200, shared.text)
const clientGrant = await connect(client, [...READ, 'annotations:write'])
const made2 = await call('/backend/v1/user/api-keys', {
  method: 'POST',
  token: client.token,
  body: { name: 'e2e', allProjects: true, projectIds: [], scopes: ['projects:read', 'analytics:read', 'annotations:write'] },
})
assert.equal(made2.status, 201, made2.text)
for (const [kind, token] of [['OAuth', clientGrant.tokens.access_token], ['API key', made2.json.secret]]) {
  const list = await tool(token, 'list_projects', { take: 50 })
  assert.deepEqual(list.data.results.map((p) => p.id), [otherId], list.text)
  const stats = await tool(token, 'get_stats_summary', { projectId: otherId, period: '7d' })
  assert.ok(!stats.error, stats.text)
  const hidden = await tool(token, 'get_stats_summary', { projectId, period: '7d' })
  assert.ok(hidden.error, 'a project that is not shared stays hidden')
  const write = await tool(token, 'create_annotation', { idempotencyKey: `viewer-${kind.slice(0, 3)}-${stamp}`, projectId: otherId, date: '2026-12-01', text: 'no' })
  assert.ok(write.error && /403/.test(write.text), write.text)
  ok(`${kind}: a viewer reads a shared project through MCP and cannot change it`)
}

// ---------------------------------------------------- 5. refresh and theft
const first = read.tokens
const refreshed = await call('/oauth/token', { method: 'POST', form: { grant_type: 'refresh_token', client_id: read.clientId, refresh_token: first.refresh_token } })
assert.equal(refreshed.status, 200, refreshed.text)
assert.notEqual(refreshed.json.access_token, first.access_token)
ok('refresh issues a new access token')
const replay = await call('/oauth/token', { method: 'POST', form: { grant_type: 'refresh_token', client_id: read.clientId, refresh_token: first.refresh_token } })
assert.equal(replay.status, 400)
assert.equal(replay.json.error, 'invalid_grant')
const afterTheft = await mcp(refreshed.json.access_token, 'tools/list', {})
assert.equal(afterTheft.status, 401)
ok('reusing a rotated refresh token revokes the whole connection')

// ------------------------------------------------ 6. wrong client or verifier
const wrongVerifier = await connect(admin, READ).catch(() => null)
assert.ok(wrongVerifier)
const reg = await call('/oauth/register', { method: 'POST', body: { redirect_uris: [REDIRECT] } })
const bad = await call('/oauth/token', { method: 'POST', form: { grant_type: 'authorization_code', client_id: reg.json.client_id, code: 'nope', code_verifier: verifier, redirect_uri: REDIRECT } })
assert.equal(bad.status, 400)
ok('an invalid code is refused')

// ----------------------------------------------- 7. connections and revoke
const connections = await call('/backend/oauth/connections', { token: admin.token })
assert.equal(connections.status, 200)
assert.ok(connections.json.length >= 3, connections.text)
for (const connection of connections.json) {
  const gone = await call(`/backend/oauth/connections/${connection.id}`, { method: 'DELETE', token: admin.token })
  assert.equal(gone.status, 204)
}
const direct = await call('/backend/v1/oauth/token-info', { headers: { 'x-api-key': manage.tokens.access_token } })
assert.equal(direct.status, 401, 'the API rejects a revoked token immediately')
// The MCP server remembers what a credential may do for up to 30 seconds.
await new Promise((resolve) => setTimeout(resolve, 31_000))
const revoked = await mcp(manage.tokens.access_token, 'tools/list', {})
assert.equal(revoked.status, 401)
assert.match(revoked.headers.get('www-authenticate'), /invalid_token/)
ok('disconnecting an app ends its access (within the MCP cache window)')

console.log(`\nall ${step} checks passed`)
