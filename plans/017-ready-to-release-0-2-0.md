# Plan 017: 0.2.0 is ready to release, and a plugin/CLI mismatch is announced

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving on. If
> anything in "STOP conditions" occurs, stop and report; do not improvise. When
> done, update this plan's row in `plans/README.md`, unless a reviewer
> dispatched you and told you they maintain the index.
>
> **Drift check (run first)**: `git diff --stat 0085ceb..HEAD -- package.json plugin/.claude-plugin README.md plugin/hooks/session-start.mjs tests/package.test.ts`
> Plan 014 legitimately changed `plugin/hooks/`. Any other mismatch is a STOP.

## Status

- **Priority**: P1 · **Effort**: S · **Risk**: LOW · **Depends on**: 014 · **Category**: dx
- **Planned at**: commit `0085ceb`, 2026-12-24

## Why this matters

npm has only `0.1.0`, published 2026-10-08. `main` has the README, and `/plugin marketplace add` installs the plugin from `main`.
So a new user gets instructions for commands (`review`, `release`, `campaign`, `critic`, `proof`, `direction`) and themes
(`litt-dark`) the package does not have, and the README's quick start fails with "--theme must be one of mono-dark, …". This plan
prepares the release and makes the plugin say when it and the installed `ct` differ. **Publishing is the owner's step and is not part of this plan.**

## Current state

- `package.json` and `plugin/.claude-plugin/plugin.json` both have `"version": "0.1.0"`; `tests/package.test.ts` requires them equal.
- `package.json` `files`: `bin, src, templates, plugin/skills, README.md, LICENSE, NOTICE`. There is no CHANGELOG.
- `README.md:68`: "Pin a version tag (`:0.1.0`) matching your devDependency." and `README.md:78`: `container: ghcr.io/litterthanlit/continuity:0.1.0-toolchain`.
- `.github/workflows/release.yml` publishes on a pushed `v*` tag or a manual run, after the browser suite. Do not edit it.
- `plugin/hooks/session-start.mjs` finds the repo's `ct` (`findCt` in `lib.mjs` returns `<dir>/node_modules/.bin/ct`), then prints the
  output of `ct doctor`. SessionStart stdout goes into the agent's context. The plugin's own manifest is at
  `../.claude-plugin/plugin.json` relative to the hook file.
- `tests/hooks.test.ts` (from plan 014) runs the hooks in throwaway repos.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Install (fresh worktree) | `PUPPETEER_SKIP_DOWNLOAD=1 pnpm install --frozen-lockfile --prefer-offline` | exit 0 |
| Typecheck | `pnpm typecheck` | exit 0 |
| Lint | `pnpm lint` | exit 0 |
| One test file | `npx vitest run tests/<file>.test.ts` | all pass |
| All unit tests | `pnpm test` | all pass (354 passed, 30 skipped before this work) |
| Browser suite | `CT_SLOW=1 CT_BUDGET=0 npx vitest run tests/browser.slow.test.ts` | all pass, about 60s |

## Scope

**In scope**: `CHANGELOG.md` (create), `package.json` (`version`, `files` only), `plugin/.claude-plugin/plugin.json` (`version` only),
`README.md` (the two version tags and one sentence under "Releasing"), `plugin/hooks/lib.mjs`, `plugin/hooks/session-start.mjs`,
`tests/package.test.ts`, `tests/hooks.test.ts`.

**Out of scope**: publishing, tagging, `.github/`, `pnpm-lock.yaml`, dependency versions, `src/` (another plan is editing it at the same time).

## Git workflow

- Work on the branch your worktree is on. One commit per logical unit.
- Message style, from `git log`: `Area: what is now true`, e.g. `CLI: a --json document reaches a pipe whole`, `Gate: a check records only the sources it audited`.
- Do NOT push or open a PR. Do NOT add model names to commits or code.

## Steps

### Step 1: Version 0.2.0

Set both versions, and the two README tags, to `0.2.0`. Add `CHANGELOG.md` to `files`.

**Verify**: `pnpm install --frozen-lockfile --prefer-offline` → exit 0 (the lockfile holds no own version).

### Step 2: CHANGELOG.md

Keep a Changelog format, newest first: `## 0.2.0 (unreleased)` and `## 0.1.0 (2026-10-08)` ("First release."). Write for people upgrading from 0.1.0;
group as Changed (breaking first), Added, Fixed; one plain sentence per item; no PR lists. Get the facts from
`git log --first-parent 6362f75..HEAD`, `docs/decisions/0004` to `0012` and the README, and check each named command, theme or
transition exists in `src/`. It must cover:

- Changed, breaking: themes `mono-dark`, `light-editorial`, `vivid-gradient` are gone, replaced by `litt-dark` (default) and `litt-light`; one type kit;
  the kit components ADR 0006 §6 removed or renamed; the transitions ADR 0006 §5 removed (**verify against `TRANSITIONS` in
  `src/motion/transitions.ts`**, later work brought some back); `Stage bg="lit"` (ADR 0011); unknown storyboard keys and unknown command flags are now
  errors; a `theme.ts` without a default export is an error; re-run `npx ct init` after upgrading.
- Added: registers, music sync, morph/match/carry/portal, moving gradient backgrounds, WebGL shots, `direction`, `review`, `critic`, `proof`, `release`,
  `campaign`, `mix`, Docker images, frame-by-frame deep checks.
- Fixed: `ct check` no longer passes when the browser audit did not run; the Stop hook covers work committed in the session; `ct restore` brings back every
  source file; a brand type kit in `theme.ts` applies; plus the November fixes visible in the log.

The items "unknown keys/flags", "theme.ts default export" and "brand type kit" land in plan 016, in parallel: write them as stated; you cannot verify them here.

### Step 3: Say when the plugin and `ct` differ

In `lib.mjs` add `versionNote(ctBin)`: read the plugin's version from its manifest (via `import.meta.url`) and the installed package's from
`<dirname of .bin>/@litterthanlit/continuity/package.json`. Return `null` when either cannot be read or they are equal; otherwise one or two lines
naming both versions and the fix. If the CLI is older: `npm i -D @litterthanlit/continuity@<plugin version> && npx ct init`, with a warning that commands the
skills name may be missing. If the plugin is older: `/plugin update continuity@continuity`. Compare numerically by major, minor, patch; ignore prerelease suffixes for the order.
`session-start.mjs` prints the note before the doctor output. Never throw. It must read files only, so it also works with `ct` 0.1.0.

### Step 4: Tests

- `tests/package.test.ts`: every `continuity:<x.y.z>` or `` `:x.y.z` `` image tag in README.md equals `pkg.version`; the first `## ` heading of CHANGELOG.md names
  `pkg.version`; `files` includes `CHANGELOG.md`.
- `tests/hooks.test.ts`: with a fake `node_modules/@litterthanlit/continuity/package.json` at 0.1.0, SessionStart prints both versions and the npm command; at 99.0.0 it
  prints the plugin command; at the same version it prints neither.

**Verify**: `npx vitest run tests/package.test.ts tests/hooks.test.ts` → all pass.

### Step 5: README "Releasing"

Add one sentence: move the changelog's top entry from "unreleased" to the date, and release whenever a user-facing command, theme or skill changes, because the plugin installs from `main`.

**Verify**: `pnpm verify` → exit 0; `node scripts/pack-smoke.mjs` → `✔ pack smoke passed`.

## Done criteria

- [ ] `pnpm verify` and `node scripts/pack-smoke.mjs` exit 0
- [ ] `npm pack --dry-run 2>&1 | grep CHANGELOG.md` matches
- [ ] `grep -rn "0\.1\.0" README.md package.json plugin/.claude-plugin` → no matches
- [ ] No tag created (`git tag` unchanged); `git status` shows only in-scope files

## STOP conditions

- Any step seems to need `npm publish`, a git tag, a workflow run or a push.
- `pnpm install --frozen-lockfile` fails after the version change.

## Maintenance notes

- Owner's release steps after merge: date the changelog entry, then run the Release workflow on `main` or push `v0.2.0`.
- Until then the README on `main` still describes an unpublished version.
