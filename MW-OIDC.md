# MW Identity sign-in for Swetrix Community Edition

Upstream corresponding source: https://github.com/Swetrix/swetrix/tree/4feb239160b6fa204763d416033f6086bbda9a84 (AGPL-3.0; retain upstream license and notices).
The original experimental patches are now applied directly to native source in this fork.
Corresponding modified source is this fork. Retain the license and provide source as required by AGPL.

## Deploy

Use `feature/oidc` and `docker-compose.stackport.yml`. Route HTTPS to `gateway:80` and retain the existing ClickHouse and Redis volumes. The source build requires several GB of RAM and internet access.

Configure a private MW Identity v2 application and environment with eligible subjects. Register a confidential client with `client_secret_basic`, authorization code with S256, the `openid`, `email` and `profile` scopes, and a grant to the issuer's `/oauth/userinfo` resource. Register the exact `${BASE_URL}/socialised` callback. MW Analytics uses `https://analytics.mattediworks.com/socialised`.

Stackport .env additions/changes:
- OIDC_ISSUER=https://identity.mattediworks.com
- OIDC_DISCOVERY_URL=https://identity.mattediworks.com/.well-known/openid-configuration
- OIDC_ENABLED=true enables the MW Identity button on sign-in and sign-up.
- OIDC_ALLOW_PROVISIONING=true lets any account eligible in the MW Identity application sign in and get an analytics profile. Eligibility is controlled in MW Identity.
- Administrators follow the MW Identity account role. The `profile` scope releases `mw_role`; an account with `mw_role=admin` is an administrator here. Only administrators can create projects, share projects, manage groups, search users and receive transferred projects. Other users see only projects shared with them (directly or through a group) and skip onboarding. The role is recorded at each sign-in, so a promotion or demotion takes effect the next time that user signs in. A root operator sets it in MW Identity with `setSubjectState` and a `role`.
- ADMIN_USER_IDS and/or ADMIN_OIDC_SUBJECTS (comma-separated, optional): break-glass administrators that do not depend on the MW Identity role. Leave empty normally.
- OIDC_ALLOW_UNVERIFIED_EMAIL=true permits first-time sign-in without a verified email when provisioning is enabled. It defaults to false.
- OIDC_ONLY_AUTH=false keeps local password sign-in available for existing local accounts. With `true`, the login page offers only MattediWorks sign-in, signup redirects to login, and the API disables password sign-in and registration. Confirm operator access through MW Identity before enabling that mode.
- OIDC_CLIENT_ID and OIDC_CLIENT_SECRET: actual confidential credentials.
- OIDC_PROMPT (optional, empty by default): with no prompt, MW Identity reuses the user's consent and, if they are already signed in to Identity, signs them straight in. Signing out of analytics does not sign out of Identity, so the next sign-in uses the same account; switch accounts by signing out of MW Identity. `select_account` makes Identity show its confirm page (account and scopes) on every sign-in, which suits shared computers. `login` forces a fresh Identity sign-in.
- Keep DISABLE_REGISTRATION=true. Stock Swetrix allows first password account even with this setting; restrict access during bootstrap. Keep actual proxy trust CIDR restricted. No mocked SMTP in production.

Provisioning is separate from password signup. New analytics profiles require a verified email by default. With `OIDC_ALLOW_UNVERIFIED_EMAIL=true`, a profile without a verified email receives a non-deliverable address under `mw-identity.invalid`. Turning the setting off requires these users to verify their MW Identity email before signing in again. They keep their existing analytics profile and placeholder address. A deterministic application-local UUIDv8 based on exact issuer/subject with an application namespace is used for identity mapping. Existing local accounts (UUIDv4) are never linked by email; if a local account already uses a verified email, use a distinct eligible test account. Explicit linking/migration is not implemented. Password login/reset is disabled for managed accounts. Existing local accounts are preserved. Later email changes do not rebind an identity.

## Security and changes

A host-only Secure HttpOnly cookie binds initiation and callback to the same browser. The frontend checks the origin on initiation and uses a fixed redirect URI. The callback exchanges the code server-side, consumes the Redis transaction and result once, and sets Swetrix session cookies before redirecting to local 2FA, onboarding or the dashboard. It removes callback parameters before rendering a page. The frontend launcher and gateway omit callback query strings from access logs.

Discovery is pinned to the configured issuer and MW Identity v2 endpoints. The API verifies the callback issuer, RS256 signature and key ID, client audience, nonce, token times and access-token hash before fetching subject-matched UserInfo. The authorization request selects the UserInfo resource explicitly. Identity tokens stay on the server during sign-in and are discarded afterward. The gateway keeps the OIDC API endpoints internal.

Swetrix logout ends the local session. Back-channel logout, immediate revocation of existing Swetrix sessions and explicit account linking remain outside this integration. When an account loses eligibility at MW Identity, its existing Swetrix session follows the local expiration and logout rules.

## Acceptance checks

1. Run `npm run test:community-startup` in `backend` and `npm run typecheck` in `web`. Build both Docker images and verify container health.
2. Verify discovery TLS/DNS from the API container (no TLS bypass or internal HTTP workaround).
3. Initiate from sign-in and sign-up; nonce, state, S256 and exact redirect present.
4. Complete consent, Basic token exchange, UserInfo grant and first login; repeat login maps to same account.
5. Wrong response issuer, nonce, aud, at_hash, missing browser cookie, state replay and stolen state from another browser must fail.
6. Another subject or local account with same email must not be linked. Verify password reset cannot take over managed accounts.
7. Verify the dashboard, onboarding and local 2FA redirects. Inspect access logs for path-only callback entries.
8. Verify eligibility removal blocks a new login. Verify Swetrix logout and local session expiry independently.
