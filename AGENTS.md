# Manaaki — Agent Notes

## Project

TanStack Start SPA (React 19, TypeScript 6, Vite 8). Connects to a self-hosted
Mealie instance via a generated `@hey-api/openapi-ts` client.

### API proxy architecture

Mealie credentials live **only on the server** — never in the JS bundle. In
production, nginx (port 80) serves static files, proxies `/ingest/*` to PostHog,
and forwards `/api/*` and SSR requests to the loopback Node BFF (`server.js` on
`127.0.0.1:3000`). The BFF enforces CSRF and route allowlists (`src/server/allowlist.ts`)
and injects `Authorization: Bearer` using either the signed-in user's Mealie JWT
from the encrypted session cookie or `MEALIE_READONLY_TOKEN` for anonymous
read-only routes. See `.agents/skills/nginx-api-proxy/SKILL.md` for full
documentation.

**Runtime environment variables** (set in Dokploy → Environment, not build args):

| Variable | Purpose |
|----------|---------|
| `MEALIE_INTERNAL_URL` | Docker-internal URL for Mealie (e.g. `http://scottfamilynz-mealie-cvtizz-mealie-1:9000`) |
| `MEALIE_READONLY_TOKEN` | Shared Mealie API token used for anonymous, read-only browsing |
| `SESSION_SECRET` | Secret encrypting the Manaaki session cookie (`>= 16` chars enforced in production; 32+ recommended) |
| `PUBLIC_ORIGIN` | Optional. Canonical public origin for OIDC `redirect_uri` and CSRF `Origin` validation |
| `POSTHOG_PROJECT_TOKEN` | Optional. Server traces, metrics and AI events; defaults to the build's `VITE_PUBLIC_POSTHOG_PROJECT_TOKEN` |
| `POSTHOG_INGESTION_HOST` | Optional. Defaults to `https://eu.i.posthog.com` |

Server tracing, metrics and AI observability are described in `docs/observability.md`.

For local development, copy `.env.example` to `.env` and set `MEALIE_INTERNAL_URL`,
`MEALIE_READONLY_TOKEN`, and `SESSION_SECRET`. `vite.config.ts` loads those into
`process.env` so the TanStack Start BFF routes handle `/api/*` directly (no Vite
proxy is used for `/api/*`); Vite still proxies `/ingest/*` to PostHog.

**Do not** set `VITE_MEALIE_API_TOKEN` or `VITE_MEALIE_BASE_URL` — those were
removed to prevent tokens from leaking into the JS bundle.

## Code Style

No comments. Code should be self-explanatory through clear naming and structure.

- Use descriptive variable and function names
- Only add a comment if it explains a non-obvious workaround or external constraint that cannot be expressed in code
- If code needs a comment to be understood, refactor it first

Linting is **oxlint** (`.oxlintrc.json`) and formatting is **oxfmt** (`.oxfmtrc.json`).
oxfmt also sorts imports, Tailwind classes, and package.json keys — never hand-order
these. Suppress a lint finding with `// eslint-disable-next-line <plugin>/<rule> -- reason`.

## Skills

Agent skills from `vercel-labs/agent-skills` are symlinked under `.devin/skills/`.
The symlinks point into `.agents/` (gitignored). After cloning, restore them with:

```
npx skills add vercel-labs/agent-skills --yes
```

To update to the latest versions:

```
npx skills update vercel-labs/agent-skills --yes
```

## Commands

| Task                  | Command                  |
| --------------------- | ------------------------ |
| Dev server            | `pnpm dev`               |
| Type-check            | `pnpm type-check`        |
| Lint + format check   | `pnpm check`             |
| Lint & format fix     | `pnpm check:fix`         |
| Format (oxfmt)        | `pnpm format`            |
| Full validation       | `pnpm validate`          |
| Build                 | `pnpm build`             |
| Run unit tests        | `pnpm test`              |
| Run tests (watch)     | `pnpm test:watch`        |
| Run e2e tests         | `pnpm test:e2e`          |
| Run PWA browser tests | `pnpm test:pwa` (build first) |
| Regenerate API client | `pnpm generate`          |

## Route File Constraints

Route files in `src/routes/` are processed by TanStack Router's SSR module runner. Two hard rules:

- **Only export `Route`** from a route file. Any other named export causes the module runner to re-evaluate the file in an SSR context, which breaks CJS-packaged dependencies (e.g. `@mdi/react`) with a misleading "Named export not found" error. Extract shared components into `src/components/` instead.
- **Prefix test files with `-`** (e.g. `-recipes.index.test.tsx`) so the router ignores them. Files without this prefix that don't export `Route` will trigger a warning and be excluded from the route tree anyway, but the `-` prefix is explicit and avoids the warning.

## Tests

**Every code change must include tests.** This is non-negotiable.

- New utility functions → unit tests in a co-located `.test.ts` file
- New or modified components → render/interaction tests in a co-located `.test.tsx` file
- Bug fixes → a test that fails before the fix and passes after
- See `.agents/skills/react-testing/AGENTS.md` for the full testing guide

## Before Committing

Run these in order before staging any commit. The pre-commit hook runs them
automatically, but running manually first saves time:

```bash
pnpm check:fix    # lint + format with auto-fix (stages may change files)
pnpm type-check   # TypeScript — must be clean
pnpm test         # unit tests — all must pass
```

## Git Hooks (prek)

Git hooks are managed by **prek** — config lives in `prek.toml`, not in any
shell scripts. See `.agents/skills/prek/AGENTS.md` for the full reference.

| Hook | Stage | What it runs |
|------|-------|-------------|
| `lint-format` | pre-commit | `pnpm check:fix` |
| `type-check` | pre-commit | `pnpm type-check` |
| `check-skills` | pre-commit | `pnpm check:skills` |
| `test` | pre-push | `pnpm test` |
| `build` | pre-push | `pnpm build` |

To run hooks manually: `npx prek run --stage pre-commit --all-files`

<!-- intent-skills:start -->
## Skill Loading

Before editing files for a substantial task:
- Run `pnpm dlx @tanstack/intent@latest list` from the workspace root to see available local skills.
- If a listed skill matches the task, run `pnpm dlx @tanstack/intent@latest load <package>#<skill>` before changing files.
- Use the loaded `SKILL.md` guidance while making the change.
- Monorepos: when working across packages, run the skill check from the workspace root and prefer the local skill for the package being changed.
- Multiple matches: prefer the most specific local skill for the package or concern you are changing; load additional skills only when the task spans multiple packages or concerns.
<!-- intent-skills:end -->

## Local Skills

These live under `.devin/skills/<name>/SKILL.md` (not managed by intent) — read the
SKILL.md directly when the task matches:

- **nginx-api-proxy** — adding Mealie API endpoints, changing nginx routing/headers/rate limits, PostHog `/ingest` proxy, allowed routes, internal Docker URL, Mealie connectivity, or `MEALIE_INTERNAL_URL` / `MEALIE_READONLY_TOKEN` / `SESSION_SECRET`
- **react-testing** — writing tests, setting up vitest, react testing library, playwright, unit/component/hook/e2e tests, mocking, userEvent, screen queries, jest-dom, or debugging act warnings
- **prek** — adding, removing, or modifying git hooks, changing hook stages, debugging hooks not running, reinstalling prek after cloning, or understanding what runs on commit or push
