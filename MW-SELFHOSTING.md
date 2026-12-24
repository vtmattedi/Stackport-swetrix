# Stackport-swetrix — MW Analytics self-hosting

The `stackport` distribution and `feature/oidc` are based on Swetrix v5.5.4 (4feb239160b6fa204763d416033f6086bbda9a84).
MCP source imported from upstream main at 488dafa30e48d56dd4f4f47c7ea93a389bfc4473, because the v5.5.4 tag predates the package. Validate API compatibility before relying on it.

## Stackport setup

| Field | Value |
| --- | --- |
| Repository | vtmattedi/Stackport-swetrix |
| Branch | `stackport` (the distribution; it includes MW Identity sign-in) |
| Compose file | docker-compose.stackport.yml |
| HTTP ingress | gateway:80 |
| Public protocol | HTTPS (Stackport terminates TLS) |
| Health check path | /healthz |
| Managed environment file | .env |

Create a root managed .env using .env.example as a template. Set BASE_URL and PUBLIC_HOST to the selected domain.
Generate independent SECRET_KEY_BASE, CLICKHOUSE_PASSWORD and REDIS_PASSWORD for a fresh deployment. For a restore or in-place migration preserve the existing credentials and data. Never commit or print real secrets.
Use actual trusted proxy CIDR and an operator IP CIDR; do not trust 0.0.0.0/0. The PoC allowlist applies to all routes except /healthz, including tracking; this is not yet a public collection endpoint. MCP and its OAuth endpoints use `MCP_ALLOW_CIDR`, which defaults to the operator CIDR.
Set up SMTP if needed. `SMTP_MOCK=false` by default. `DISABLE_REGISTRATION=true` blocks password registration after the first account. Restrict access during initial bootstrap. On `feature/oidc`, MW Identity is disabled by default and can be enabled using the [MW Identity setup guide](MW-OIDC.md).

No host ports, host networks, privileged containers, or external named volumes. Only gateway is exposed to Stackport; database and application services remain on the project's internal network.
Build frontend and backend from native source and MCP from packages/mcp-server. The MCP signs users in with OAuth and offers tools by the scopes they grant (see [MW-MCP.md](MW-MCP.md)); the HTTP health probe verifies the unauthenticated endpoint rejects requests.
All six services have container health checks. The gateway health endpoint checks frontend liveness; verify API and database health separately.
The user and refresh-token inserts explicitly wait for ClickHouse persistence; analytics inserts retain upstream behavior. HTTPS self-hosted auth cookies use Secure. Build contexts exclude secret env files.

## Deployment and verification

On a machine with Docker Compose v2, from the repo root with a suitable local .env:
```sh
docker compose -f docker-compose.stackport.yml config --quiet
docker compose -f docker-compose.stackport.yml build
docker compose -f docker-compose.stackport.yml up -d --wait
docker compose -f docker-compose.stackport.yml ps
```
Do not publish ports locally unless using a separate, uncommitted development override. Stackport routes the gateway automatically once configured.
On Stackport check /healthz, all container health statuses, initial login, project creation and an authenticated read-only MCP call. Source builds need several GB of available RAM and disk; monitor the host.
The legacy analytics-poc project #63 is still live. Prefer a separate test project/domain; before cutover back up and test restore of ClickHouse and Redis. New projects receive new volumes. Never delete the old volumes or assume the new project can mount them.

## Branch policy

Keep main clean for upstream synchronization; stackport is the long-lived distribution branch.
`mw-selfhosting`, `mw-oidc` and `feature/oidc` are historical; `feature/oidc` was merged into `stackport`. Work on a feature branch, then merge it into `stackport`.
Preserve AGPL and separately MIT-licensed MCP notices and corresponding source obligations. No production/customer data until authentication, isolation, backup and compatibility checks pass.
This configuration is prepared for Stackport; actual image builds and live deployment must still be verified.
