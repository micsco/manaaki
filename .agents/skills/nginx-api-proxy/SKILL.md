---
name: nginx-api-proxy
description: >-
  Architecture and configuration guide for Manaaki's nginx reverse proxy and
  Node BFF proxy to Mealie and PostHog. Use when adding Mealie API endpoints to
  the allowlist, changing nginx routing, security headers, rate limits, or
  PostHog /ingest proxying, configuring MEALIE_INTERNAL_URL,
  MEALIE_READONLY_TOKEN, or SESSION_SECRET, or troubleshooting API connectivity
  in production or local development.
metadata:
  author: manaaki
  version: "2.0.0"
---

# nginx Reverse Proxy and Mealie BFF Proxy

## When to load this skill

Load this skill when:
- Adding a new Mealie API endpoint or HTTP method to the allowlist
- Changing how `MEALIE_INTERNAL_URL`, `MEALIE_READONLY_TOKEN`, or `SESSION_SECRET` are configured
- Modifying nginx routing, caching, rate limiting, security headers, or timeouts
- Configuring or debugging the PostHog `/ingest` reverse proxy
- Troubleshooting API connectivity or Docker networking between Manaaki and Mealie

---

## Architecture overview

In production, the container runs **two processes** started by `docker-entrypoint.sh`:

1. **nginx** (port `80`) — terminates internal HTTP from Traefik/cloudflared, serves static files from `/app/html`, applies security headers and rate limits, proxies `/ingest/*` directly to PostHog EU, and forwards `/api/*`, `/sitemap.xml`, `/llms.txt`, and unmatched paths (`@ssr`) to the Node BFF on loopback (`http://127.0.0.1:3000`).
2. **Node BFF / SSR server** (`server.js`, running as the unprivileged `nginx` user via `su-exec` on `127.0.0.1:3000`) — serves the TanStack Start server build, enforces CSRF and Mealie route allowlists, manages encrypted session cookies, injects `Authorization: Bearer <token>`, and enforces upstream concurrency limits and timeouts.

```text
Browser
  │  /api/* (session cookie when signed in; no Mealie token in browser)
  ▼
nginx (Manaaki container, port 80)
  ├─ /assets/*, /version.json, /manifest.webmanifest, icons → /app/html
  ├─ /ingest/* → PostHog EU (strips Cookie & Authorization, hides Set-Cookie)
  └─ /api/*, /sitemap.xml, /llms.txt, @ssr → http://127.0.0.1:3000
       ▼
     Node BFF (server.js / TanStack Start)
       │  enforces CSRF + allowlist, injects Bearer token (user JWT or MEALIE_READONLY_TOKEN)
       ▼
     Mealie container (internal Docker network, port 9000)
```

Mealie tokens and `SESSION_SECRET` **never** appear in the JS bundle or browser DevTools.

---

## Configuration files

| File | Purpose |
| ---- | ------- |
| `nginx.conf.template` | nginx server block; copied directly to `/etc/nginx/conf.d/default.conf` in `Dockerfile` (no `envsubst`) |
| `nginx-security-headers.conf` | Shared security headers installed at `/etc/nginx/snippets/security-headers.conf` |
| `docker-entrypoint.sh` | Starts `su-exec nginx node /app/server.js` and `nginx -g 'daemon off;'` |
| `server.js` | Loopback-only (`127.0.0.1:3000`) `srvx/node` server for `dist/server/server.js` |
| `Dockerfile` | Builds app, strips `.map` files, copies nginx config, and runs `scripts/test-nginx.mjs` during build |
| `scripts/test-nginx.mjs` | Build-time nginx test suite verifying headers, caching, PostHog stripping, BFF cookies, and rate limits |
| `src/routes/api.$.ts` | Catch-all TanStack Start server route delegating `/api/*` to `handleApiProxy` |
| `src/server/proxy.ts` | Streams allowlisted requests to Mealie with token injection, JWT refresh, timeouts, and concurrency slots |
| `src/server/allowlist.ts` | Anonymous and authenticated Mealie route allowlists and path canonicalisation |
| `src/server/csrf.ts` | `Sec-Fetch-Site` and `Origin` checks wired globally in `src/start.ts` |
| `src/server/env.ts` | Runtime environment variable accessors and defaults |
| `vite.config.ts` | Loads server-only vars into `process.env` for `pnpm dev` and mirrors the PostHog `/ingest/*` proxy |
| `.env.example` | Documents runtime and build-time environment variables |

---

## Environment variables

These are **runtime** variables (set in Dokploy → Environment, not build args):

| Variable | Required | Description | Default / Example |
| -------- | -------- | ----------- | ----------------- |
| `MEALIE_INTERNAL_URL` | Yes | Internal Docker URL for Mealie | `http://scottfamilynz-mealie-cvtizz-mealie-1:9000` |
| `MEALIE_READONLY_TOKEN` | Yes | Shared Mealie token for anonymous read-only routes | `eyJhbGc...` |
| `SESSION_SECRET` | Yes | Key encrypting the Manaaki session cookie (`>= 16` chars enforced in production; 32+ recommended) | random hex/base64 |
| `PUBLIC_ORIGIN` | Optional | Canonical public origin for OIDC `redirect_uri` and CSRF validation | `https://manaaki.micsco.nz` |
| `MEALIE_READ_TIMEOUT_MS` | Optional | Upstream timeout for read requests (ms) | `15000` |
| `MEALIE_WRITE_TIMEOUT_MS` | Optional | Upstream timeout for write requests (ms) | `120000` |
| `MEALIE_CONCURRENCY_LIMIT` | Optional | Max concurrent non-image requests to Mealie | `6` |
| `MEALIE_QUEUE_TIMEOUT_MS` | Optional | Max wait time for a concurrency slot before returning `503` (ms) | `10000` |
| `MEALIE_STALLED_SLOT_HOLD_MS` | Optional | Cooldown hold after stalled upstream failure (ms) | `30000` |

> **Never** set `VITE_MEALIE_API_TOKEN` or `VITE_MEALIE_BASE_URL` — tokens must never be prefixed with `VITE_`. Public "View in Mealie" links use the build-time arg `VITE_PUBLIC_MEALIE_BASE_URL`.

---

## Mealie API allowlist

Route and method allowlisting is enforced in `src/server/allowlist.ts` (not in nginx). Paths are canonicalised by `canonicalizeApiPath` before matching; malformed, double-encoded, backslash, or dot-segment paths return **400 Bad Request**, and disallowed routes or methods return **403 Forbidden**.

- **`ANONYMOUS_ROUTES`** (uses `MEALIE_READONLY_TOKEN`): `GET` only for `/api/recipes`, `/api/recipes/{}`, and `/api/media/recipes/{}/images/{}`.
- **`AUTHENTICATED_ROUTES`** (uses the signed-in user's Mealie JWT from the encrypted session cookie): `GET`, `POST`, `PUT`, `PATCH`, and `DELETE` patterns defined in `src/server/allowlist.ts`.
- **Reserved recipe segments**: `bulk-actions`, `create`, `exports`, `shared`, `suggestions`, `test-scrape-url`, and `timeline` are excluded from matching the `{}` slug segment in `/api/recipes/{}`.
- **Dedicated BFF endpoints** (handled by their own route files under `src/routes/` rather than `api.$.ts`): `/api/auth/oauth`, `/api/auth/complete`, `/api/auth/me`, `/api/auth/logout`, and `/api/manaaki/recipe-versions/draft`.

### Adding a new Mealie endpoint

1. Add the route pattern (using `{}` for single path segments) under the appropriate HTTP method in `AUTHENTICATED_ROUTES` in `src/server/allowlist.ts` — and in `ANONYMOUS_ROUTES` only if anonymous read-only access is intended.
2. Add unit tests in `src/server/allowlist.test.ts` (and `src/server/proxy.test.ts` if proxy behaviour changes).
3. Only edit `nginx.conf.template` if the route needs custom nginx handling (for example, a dedicated rate limit like `/api/auth/oauth` or an extended `proxy_read_timeout` like `/api/manaaki/recipe-versions/draft`). If you change nginx config, update `scripts/test-nginx.mjs` and `src/server/dockerfile.test.ts` as needed.

---

## nginx behaviour

### Forwarded headers and real client IP

- `map $http_x_forwarded_proto $client_proto` preserves Traefik's `X-Forwarded-Proto` (falling back to `$scheme` when absent) so the BFF knows when the external request arrived over HTTPS.
- `set_real_ip_from` trusts private Docker/Traefik/cloudflared ranges (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `127.0.0.1`, `fc00::/7`) with `real_ip_header X-Forwarded-For` and `real_ip_recursive on` so rate limits key on the visitor rather than Traefik.

### Rate limits and BFF routing

- `auth_limit` (`15r/m`, `burst=15 nodelay`, `429`) protects `/api/auth/oauth` and `/api/auth/complete`.
- `discovery_limit` (`30r/m`, `burst=20 nodelay`, `429`) protects `/sitemap.xml` and `/llms.txt`.
- `/api/*` proxies to `$ssr_server` (`http://127.0.0.1:3000`) with `proxy_buffering off` so streaming/SSE responses pass through unmodified, and sets `proxy_read_timeout 135s` so the BFF's write timeout (`120s`) and queue wait (`10s`) complete before nginx times out.
- `/api/manaaki/recipe-versions/draft` additionally raises `proxy_read_timeout` to `95s`.

### Static assets and security headers

- `*.map` requests always return `404` (and `.map` files are also deleted during the Docker build after optional PostHog upload).
- `/assets/` serves hashed assets with `expires 1y` and `Cache-Control: public, immutable`; missing assets fall back to `@missing_asset` (`404`, `Cache-Control: no-store`).
- `/version.json` uses `Cache-Control: no-store`; `/manifest.webmanifest`, app icons, and `/` use `Cache-Control: no-cache`.
- Every `location` block that defines its own `add_header` must re-include `/etc/nginx/snippets/security-headers.conf`, because nginx drops server-level `add_header` directives when a location defines any `add_header`.

### PostHog reverse proxy

nginx proxies `/ingest/*` to PostHog EU, mirroring the Vite dev proxy in `vite.config.ts`:

| Location | Upstream | Purpose |
| -------- | -------- | ------- |
| `/ingest/static` | `https://eu-assets.i.posthog.com` | Static assets (JS snippet) |
| `/ingest/array` | `https://eu-assets.i.posthog.com` | Array configuration/ingestion |
| `/ingest` | `https://eu.i.posthog.com` | Event and session replay ingestion (`client_body_buffer_size 1m`) |

All three locations strip the `/ingest` prefix, enable `proxy_ssl_server_name on` (required for SNI), clear `Cookie` and `Authorization` before forwarding, and hide upstream `Set-Cookie`.

### Split DNS resolvers and variable `proxy_pass`

`proxy_pass` targets variables (`$ssr_server`, `$posthog`, `$posthog_assets`) rather than literals so nginx defers DNS resolution to request time and re-resolves according to the `valid=` TTL:

- **Internal BFF locations**: `resolver 127.0.0.11 valid=10s;` (Docker's embedded DNS).
- **PostHog locations**: `resolver 8.8.8.8 1.1.1.1 valid=60s ipv6=off;` (public DNS).

Keeping internal and public resolvers separate prevents public resolvers from returning `NXDOMAIN` for Docker-internal names.

---

## Local development

1. Copy `.env.example` to `.env`.
2. Set `MEALIE_INTERNAL_URL`, `MEALIE_READONLY_TOKEN`, and `SESSION_SECRET`.
3. Run `pnpm dev`.

`vite.config.ts` loads `MEALIE_INTERNAL_URL`, `MEALIE_READONLY_TOKEN`, and `SESSION_SECRET` into `process.env` so TanStack Start BFF server routes handle `/api/*` directly (no Vite proxy is needed for `/api/*`). Vite still proxies `/ingest/*` to PostHog EU.

---

## Dokploy deployment

### Network setup (internal routing to Mealie)

Mealie runs as an isolated compose service (`scottfamilynz-mealie-cvtizz`). To let the Manaaki Node BFF reach Mealie over Docker's internal network:

1. In Dokploy → Manaaki → **Advanced → Network (Swarm)**, attach network `scottfamilynz-mealie-cvtizz_default`.
2. In Dokploy → Manaaki → **Environment**, set `MEALIE_INTERNAL_URL`, `MEALIE_READONLY_TOKEN`, `SESSION_SECRET`, and (recommended) `PUBLIC_ORIGIN`:

```env
MEALIE_INTERNAL_URL=http://scottfamilynz-mealie-cvtizz-mealie-1:9000
MEALIE_READONLY_TOKEN=<readonly-mealie-token>
SESSION_SECRET=<32+-char-random-secret>
PUBLIC_ORIGIN=https://manaaki.micsco.nz
```

If unsure of the Mealie container name, run on the Dokploy host:

```sh
docker ps --filter "name=mealie" --format "{{.Names}}"
```

---

## Verification

- Run `pnpm test` to verify `src/server/allowlist.test.ts`, `src/server/proxy.test.ts`, `src/server/csrf.test.ts`, and `src/server/dockerfile.test.ts`.
- Run `docker build .` (or `node scripts/test-nginx.mjs nginx.conf.template` inside an environment with nginx and `/etc/nginx/snippets/security-headers.conf`) to verify nginx routing, headers, caching, PostHog credential stripping, and rate limits.

---

## Security properties

- Mealie tokens and `SESSION_SECRET` exist only in the container's runtime environment — never in image layers, the JS bundle, or browser-accessible storage.
- `src/server/proxy.ts` strips incoming `Authorization`, `Cookie`, forwarding, and telemetry headers before forwarding to Mealie, and strips upstream `Set-Cookie`.
- nginx strips `Cookie` and `Authorization` on `/ingest/*` so session credentials never leak to PostHog.
- Non-safe requests are CSRF-checked via `Sec-Fetch-Site` and `Origin` in `src/server/csrf.ts`.
- The Node BFF runs as the unprivileged `nginx` user bound solely to `127.0.0.1:3000`.
