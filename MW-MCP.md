# MCP for MW Analytics

The `mcp` service (`packages/mcp-server`, MIT) exposes MW Analytics to AI assistants at `https://<host>/mcp`. Users connect with OAuth; there is no API key to copy. Source is this fork; the MCP package began as upstream `488dafa30`.

## Connecting

- **claude.ai or Claude Desktop:** add a custom connector with the URL `https://<host>/mcp`. Claude registers itself, sends you to MW Analytics to sign in (MW Identity) and shows the consent page.
- **Claude Code:** `claude mcp add --transport http mw-analytics https://<host>/mcp`, then `/mcp` to sign in.
- **API keys still work:** send a scoped key (`swx_…`, Account settings → API keys) as `Authorization: Bearer`.

The gateway only lets `MCP_ALLOW_CIDR` reach `/mcp`, `/.well-known/oauth-*` and `/oauth/{authorize,token,register}`. It defaults to `POC_OPERATOR_CIDR` (closed). Set `MCP_ALLOW_CIDR=0.0.0.0/0` for connectors such as claude.ai; these routes need a token, and the consent page (`/oauth/consent`) stays behind `POC_OPERATOR_CIDR`.

## Consent

The consent page offers three levels, with Read analytics selected:

| Level | Grants | Who |
| --- | --- | --- |
| Read analytics | analytics, events, errors, goals, flags, projects, funnels, annotations, groups (all read) | everyone |
| Write data | annotations and funnels (write) | everyone, in projects they can edit |
| Manage projects and groups | `projects:write`, `groups:write` | administrators only |

"Customise permissions" shows each scope. "Which projects?" is always visible: all projects the user can open, one group, or chosen projects. Managing projects and groups needs all projects. The server enforces all of this; the page only reflects it.

## Tokens

- Access tokens (`swo_…`) last 1 hour; refresh tokens (`swr_…`) 30 days and rotate on use. Presenting a rotated refresh token again revokes the whole connection.
- Only hashes are stored (`oauth_token`, ClickHouse). Clients are registered dynamically (`oauth_client`); every client is public and uses PKCE S256.
- Group-limited connections fix their project list when a token is issued and refresh it on each refresh.
- Users list and disconnect apps under Account settings → Connected apps. A revoked token fails at the API at once and at the MCP within 30 seconds.

## Tools

Tools are offered according to the granted scopes. Reading: `list_projects`, `get_project`, `list_groups`, `list_goals`, `list_segments`, `list_funnels`, `list_annotations`, stats, events, funnel and error tools. Writing: `create_project`, `create_annotation`, `create_funnel`; groups: `create_group`, `rename_group`, `delete_group`, `add_group_member`, `set_group_member_role`, `remove_group_member`, `assign_project_to_group`, `unassign_project_from_group`. Deleting a group or removing a member needs `confirm: true`.

Upstream's MCP called `GET /v1/project/directory`, which API v5.5.4 lacks (issue Mw-Analytics#1). The backend now provides it, plus `v1/goal` and `v1/project-group` aliases.

## Testing

`cd packages/mcp-server && npm test` runs the MCP tests. `BASE=http://localhost:8088 node backend/tests/oauth-e2e.mjs` runs the whole flow (registration, consent, tokens, scopes, restriction, refresh theft, revocation) against a running stack whose first account is an administrator (`ADMIN_USER_IDS`).
