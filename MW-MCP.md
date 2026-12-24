# MCP for MW Analytics

The `mcp` service (`packages/mcp-server`, MIT) exposes MW Analytics to AI assistants at `https://<host>/mcp`. Users connect with OAuth; there is no API key to copy. Source is this fork; the MCP package began as upstream `488dafa30`.

## Connecting

- **claude.ai or Claude Desktop:** add a custom connector with the URL `https://<host>/mcp`. Claude registers itself, sends you to MW Analytics to sign in (MW Identity) and shows the consent page.
- **Claude Code:** `claude mcp add --transport http mw-analytics https://<host>/mcp`, then `/mcp` to sign in.
- **API keys are optional:** every tool works with an OAuth sign-in. A scoped key (`swx_…`, Account settings → API keys) sent as `Authorization: Bearer` is an alternative for scripts and the local stdio server.

The gateway only lets `MCP_ALLOW_CIDR` reach `/mcp`, `/.well-known/oauth-*` and `/oauth/{authorize,token,register}`. It defaults to `POC_OPERATOR_CIDR` (closed). Set `MCP_ALLOW_CIDR=0.0.0.0/0` for connectors such as claude.ai; these routes need a token, and the consent page (`/oauth/consent`) stays behind `POC_OPERATOR_CIDR`.

## Consent

The consent page offers three levels, with Read analytics selected:

| Level | Grants | Who |
| --- | --- | --- |
| Read analytics | analytics, events, errors, goals, flags, projects, funnels, annotations, groups, replays (all read) | everyone |
| Write data | annotations, funnels and errors (write) | everyone, in projects they can edit |
| Manage projects and groups | `projects:write`, `groups:write` | administrators only |

"Customise permissions" shows each scope. "Which projects?" is always visible: all projects the user can open, one group, or chosen projects. Managing projects and groups needs all projects. The server enforces all of this; the page only reflects it.

`replays:read` is in the read level because the session endpoints require it; the MCP reads sessions and their events but has no tool that fetches replay recordings. `errors:write` lets the assistant resolve or reopen errors; it cannot record errors (the MCP has no ingestion tools).

Connections made before 2026-12-24 keep the scopes they were granted. To get `replays:read` and `errors:write`, disconnect the app under Account settings → Connected apps and connect again.

## Tokens

- Access tokens (`swo_…`) last 1 hour; refresh tokens (`swr_…`) 30 days and rotate on use. Presenting a rotated refresh token again revokes the whole connection.
- Only hashes are stored (`oauth_token`, ClickHouse). Clients are registered dynamically (`oauth_client`); every client is public and uses PKCE S256.
- Group-limited connections fix their project list when a token is issued and refresh it on each refresh.
- Users list and disconnect apps under Account settings → Connected apps. A revoked token fails at the API at once and at the MCP within 30 seconds.

## Tools

Tools are offered according to the granted scopes (`packages/mcp-server/src/scopes.js` lists what each needs; a tool missing from that list is never offered). Change tools also need `SWETRIX_MCP_ENABLE_WRITES=true` on the `mcp` service, as `docker-compose.stackport.yml` sets.

| Area | Tools |
| --- | --- |
| Projects | `list_projects`, `get_project`, `get_projects_overview`, `get_performance_overview`, `create_project`, `update_project` |
| Reports | `get_stats_schema`, `get_dimension_values`, `get_stats_summary`, `get_stats_timeseries`, `get_stats_breakdown`, `get_live_visitors`, `get_bot_stats` |
| Analysis | `compare_breakdown`, `get_conversion_rate`, `detect_anomalies`, `get_error_rate`, `get_weekly_digest` |
| Pages and events | `get_user_journeys`, `list_page_properties`, `get_page_property_values`, `list_custom_events`, `get_custom_event_timeseries`, `get_custom_event_metadata`, `get_custom_metrics` |
| Goals and flags | `list_goals`, `get_goal_stats`, `get_goal_chart`, `list_goal_sessions`, `list_feature_flags`, `get_feature_flag`, `get_feature_flag_stats` |
| Funnels | `list_funnels`, `get_funnel`, `list_funnel_sessions`, `create_funnel`, `update_funnel`, `delete_funnel` |
| Errors | `list_errors`, `get_error`, `list_error_sessions`, `set_error_status` |
| Search Console | `get_seo_status`, `get_seo_branded_traffic`, `get_seo_positions`, `get_search_keywords` (plus `dataType: seo` on the report tools) |
| Sessions and visitors | `list_sessions`, `get_session`, `list_profiles`, `get_profile`, `list_profile_sessions` |
| Segments | `list_segments`, `create_segment`, `update_segment`, `delete_segment` |
| Annotations | `list_annotations`, `create_annotation`, `annotate_deploy`, `update_annotation`, `delete_annotation` |
| Groups | `list_groups`, `create_group`, `rename_group`, `delete_group`, `add_group_member`, `set_group_member_role`, `remove_group_member`, `assign_project_to_group`, `unassign_project_from_group` |

Tools that delete need `confirm: true`, and the assistant should ask the user first: `delete_group`, `remove_group_member`, `delete_funnel`, `delete_annotation`, `delete_segment`. `unassign_project_from_group` is marked destructive but takes no `confirm`.

The analysis tools combine several API calls:

- `compare_breakdown` runs one breakdown over two periods (by default the one just before, of equal length) and lists the values that gained or lost most. Each period is limited to its top 100 values.
- `get_conversion_rate` is converting sessions ÷ all sessions, for a custom event or a page, overall or split by a dimension.
- `detect_anomalies` flags points far from the trailing average (default: daily visitors over 4 weeks, 7-point window, z-score 3).
- `get_error_rate` is error occurrences per 1,000 pageviews, overall or by page, browser, OS, device or country.
- `get_weekly_digest` returns headline traffic, top-moving pages and referrers, errors, the slowest pages and unusual days in one call.
- `annotate_deploy` records a release; the same project, version and date never creates a second annotation.
- `get_stats_breakdown` takes `includeShare` to add each row's percentage of the period total (visitors, pageviews, users).

Breakdowns now accept `bounce_rate` and `session_duration` (for example bounce rate by `utm_source`). A row's value covers the sessions that include that value; a session that visited two pages counts toward both. `concurrency` is still timeseries only, and `entry_page`/`exit_page` still support only `visitors`.

`visitors` counts a visitor once per day, so a 7-day total is not deduplicated across days. `users` counts distinct profiles.

Requirements that are not about scopes:

- `create_project`, `update_project`, the segment changes and every group change need `projects:write` or `groups:write`, which the consent page offers only to administrators. `create_project` and the group changes also need a connection that covers all projects. A non-administrator gets a 403 even if the scope were present.
- `create_project`, `create_annotation` and `create_funnel` take a required `idempotencyKey` (any unique string, such as a UUID). Reuse it with the same arguments to retry within 24 hours without creating a duplicate.
- A tool result larger than 128 KB is refused; narrow the date range or reduce the page size.
- Reports take either `period` or both `from` and `to`, never both. `measure` works only on performance data. Goal, flag, journey, keyword and overview tools default to the last 7 days and do not take `filters`.

Upstream's MCP called `GET /v1/project/directory`, which API v5.5.4 lacks (issue Mw-Analytics#1). The backend now provides it, plus `v1/goal` and `v1/project-group` aliases.

## Testing

`cd packages/mcp-server && npm test` runs the MCP tests. `BASE=http://localhost:8088 node backend/tests/oauth-e2e.mjs` runs the whole flow (registration, consent, tokens, scopes, restriction, refresh theft, revocation) against a running stack whose first account is an administrator (`ADMIN_USER_IDS`).
