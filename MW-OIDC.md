# MW Identity experimental OIDC integration

Upstream corresponding source: https://github.com/Swetrix/swetrix/tree/4feb239160b6fa204763d416033f6086bbda9a84 (AGPL-3.0; retain upstream license and notices).
The original experimental patches are now applied directly to native source in this fork.
Corresponding modified source is this fork. Retain the license and provide source as required by AGPL.

## Deploy

Branch mw-oidc, docker-compose.stackport.yml, existing persistent volumes and gateway:80. The upstream source build can require several GB RAM, significant disk and internet access. Validate on a suitably sized Docker build host; do not disable Stackport security controls. This branch has not yet been built or runtime-tested. Roll back to main if either image fails. Do not delete volumes.

Configure a Private MW Identity application/environment with a confidential client, client_secret_basic, Code + S256, exact https://apoc.mattediworks.com/socialised callback, eligible test subjects, openid/email/profile, and explicit UserInfo resource grant https://identity.mattediworks.com/oauth/userinfo. No offline_access or back-channel logout for this experiment.

Stackport .env additions/changes:
- OIDC_ISSUER=https://identity.mattediworks.com
- OIDC_DISCOVERY_URL=https://identity.mattediworks.com/.well-known/openid-configuration
- OIDC_ENABLED=true
- OIDC_ALLOW_PROVISIONING=true (temporarily; false after intended users provision)
- OIDC_ONLY_AUTH=false until first successful test; true only after confirming recovery and existing local-account access implications.
- OIDC_CLIENT_ID and OIDC_CLIENT_SECRET: actual confidential credentials.
- Keep DISABLE_REGISTRATION=true. Stock Swetrix allows first password account even with this setting; restrict access during bootstrap. Keep actual proxy trust CIDR restricted. No mocked SMTP in production.

Provisioning is separate from password signup. A verified email is required for new analytics profiles. A deterministic application-local UUIDv8 based on exact issuer/subject with an application namespace is used for identity mapping. Existing local accounts (UUIDv4) are never linked by email; if a local account already uses the email, use a distinct eligible test account. Explicit linking/migration is not implemented. Password login/reset is disabled for managed accounts. Existing local accounts are preserved. Later email changes do not rebind an identity.

## Security and changes

A separate random host-only Secure HttpOnly cookie binds login initiation, callback and polling to the same browser. State and poll results are atomically consumed in Redis. The frontend uses a fixed redirect URI and checks same-origin requests. Callback requires response issuer; discovery is pinned to the exact issuer and known MW Identity endpoints. RS256/kid, client audience/azp, nonce, token times and at_hash are checked before subject-matched UserInfo. No OP tokens retained after login. Direct OIDC API paths are blocked by gateway; the frontend server calls them internally. Both login and signup provide the callback. User and refresh-token inserts are synchronous to address observed read-after-write failures. Auth cookies use Secure over HTTPS.

This is a PoC, not a finished SSO relying party. Back-channel logout, OP sid/local session linkage, immediate revocation of existing local sessions, explicit account linking and full automated protocol tests are still missing. The Swetrix local session lifetime still applies. Do not onboard real clients.

## Acceptance checks

1. Build both image targets; verify patch application, TypeScript build and container health.
2. Verify discovery TLS/DNS from the API container (no TLS bypass or internal HTTP workaround).
3. Initiate from sign-in and sign-up; nonce, state, S256 and exact redirect present.
4. Complete consent, Basic token exchange, UserInfo grant and first login; repeat login maps to same account.
5. Wrong response issuer, nonce, aud, at_hash, missing browser cookie, state replay and stolen state from another browser must fail.
6. Another subject or local account with same email must not be linked. Verify password reset cannot take over managed accounts.
7. Verify local user and refresh-token inserts and dashboard login. Confirm no code/token/secret in logs.
8. Test eligibility removal, logout and session expiry; implement and test back-channel logout before commercial rollout.
