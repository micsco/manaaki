---
name: prek
description: >-
  Manage git hooks in Manaaki using prek and prek.toml. Use when adding,
  removing, or modifying git hooks, changing hook stages (pre-commit vs
  pre-push), debugging hooks that are failing or not running, reinstalling
  prek shims after cloning, or understanding what runs automatically on commit
  or push.
metadata:
  author: manaaki
  version: "1.1.0"
---

# prek — Git Hook Manager

Manaaki manages git hooks with **prek** (`@j178/prek`), a fast Rust-based hook runner configured via `prek.toml` at the repository root. Do not add or modify `.pre-commit-config.yaml` — `prek.toml` is the only authoritative hook config.

## When to load this skill

Load this skill when:
- Adding, removing, or modifying a git hook in `prek.toml`
- Changing which stage a hook runs at (`pre-commit` vs `pre-push`)
- Debugging a hook that is failing or not running
- Reinstalling hook shims after cloning (`npx prek install`)
- Checking what runs automatically on commit or push

---

## Configured hooks

Config file: `prek.toml` at the repository root.

| Hook | Stage | Command | Purpose |
| ---- | ----- | ------- | ------- |
| `lint-format` | pre-commit | `pnpm check:fix` | Lint and format with `oxlint` + `oxfmt` |
| `type-check` | pre-commit | `pnpm type-check` | TypeScript type check |
| `check-skills` | pre-commit | `pnpm check:skills` | Validate Agent Skills in `.agents/skills/` |
| `test` | pre-push | `pnpm test` | Full Vitest unit test suite |
| `build` | pre-push | `pnpm build` | Verify production build |

Pre-commit hooks scope to matching file extensions via `files`. Pre-push hooks run against the full codebase.

---

## Adding or editing a hook

1. Add or update a `[[repos.hooks]]` block under `repo = "local"` in `prek.toml`:

```toml
[[repos.hooks]]
id = "my-hook"
name = "Human readable name"
entry = "pnpm my-script"
language = "system"
files = '\.(ts|tsx)$'
pass_filenames = false
```

2. Validate the configuration:

```sh
npx prek validate-config prek.toml
```

3. Verify the hook appears and runs cleanly:

```sh
npx prek list
npx prek run my-hook --all-files
```

No reinstall is required after editing `prek.toml`; the installed shims in `.git/hooks/` read `prek.toml` at execution time.

---

## Common commands

```sh
# Install or reinstall git hook shims into .git/hooks
npx prek install --overwrite --hook-type pre-commit --hook-type pre-push

# Run all pre-commit hooks manually
npx prek run --stage pre-commit --all-files

# Run all pre-push hooks manually
npx prek run --stage pre-push --all-files

# Skip a specific hook for one commit
SKIP=type-check git commit -m "wip"
```

For full field reference and troubleshooting, see [AGENTS.md](./AGENTS.md).
