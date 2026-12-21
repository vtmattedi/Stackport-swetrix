# Stackport-swetrix: MW Analytics self-hosting

Upstream stable baseline: Swetrix v5.5.4 (4feb239160b6fa204763d416033f6086bbda9a84).
MCP source imported from upstream main at 488dafa30e48d56dd4f4f47c7ea93a389bfc4473, since the v5.5.4 tag predates the package. Its API compatibility must be verified before deployment.

## Deployment

Use docker-compose.stackport.yml, managed .env based on .env.example, gateway:80 and HTTPS.
No published host ports. Set actual trusted proxy and operator CIDRs, not 0.0.0.0/0.
Frontend/backend build directly from source. MCP builds from packages/mcp-server, with write operations disabled by default.
Preserve persistent ClickHouse and Redis data. Back up and test restore before cutover.
The legacy apoc deployment remains on the archived Mw-Analytics repository; don't remove its volumes.
OIDC disabled on baseline branch: upstream authentication is not compatible with MW Identity.
See `feature/oidc` and [`MW-OIDC.md`](MW-OIDC.md) for MW Identity sign-in.

## Development

Keep main as upstream tracking branch. Work on mw-selfhosting and feature branches.
Preserve upstream AGPL and separately MIT-licensed MCP notices and corresponding source obligations.
Before deployment: compile both images, run MCP tests, smoke-test CE API compatibility, verify health and reverse proxy,
restrict registration/bootstrap, test isolation and credentials. No production or customer data before these checks pass.

The imported configuration was prepared from the old PoC, not yet built or deployed in this fork.
