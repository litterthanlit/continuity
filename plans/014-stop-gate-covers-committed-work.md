# Plan 014: Committing work does not skip the Stop gate

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving on. If
> anything in "STOP conditions" occurs, stop and report; do not improvise. When
> done, update this plan's row in `plans/README.md`, unless a reviewer
> dispatched you and told you they maintain the index.
>
> **Drift check (run first)**: `git diff --stat 0085ceb..HEAD -- src/cli/commands/gate-status.ts plugin/hooks tests`
> On a mismatch with "Current state", STOP.

## Status

- **Priority**: P1 · **Effort**: M · **Risk**: MED (a hook that blocks wrongly is annoying) · **Depends on**: none · **Category**: bug
- **Planned at**: commit `0085ceb`, 2026-12-24

## Why this matters

The README promises an agent "can't declare done while a changed project hasn't passed `ct check`".
`ct gate-status` only looks at uncommitted files, so an agent that commits before stopping (normal
in cloud sessions) bypasses the gate with no message. Also, one unreadable project makes the
command throw, and the hook then silently allows everything. After this plan the gate covers what
this session committed, a broken project blocks only itself, and failing open is announced.

## Current state

- `src/cli/commands/gate-status.ts`: `gateStates()` collects slugs from
  `git status --porcelain -z --untracked-files=all -- PROJECTS_DIR`, skipping `.continuity/`, `*.md`,
  `_defects*` and `_template`; for each it compares `sourceHash(slug)` with the recorded gate:

  ```ts
  export function gateStates(): GateState[] {
  ...
      const { combined } = sourceHash(slug);
      const it = iterationForHash(readState(slug), combined);
      const passing = Boolean(it?.gate?.ok);
  ...
  usage: "ct gate-status [--json]",
      const states = gateStates();
      if (flagBool(a, "json")) log(JSON.stringify(states));
  ```

  `readState` throws on a truncated `state.json`; `sourceHash` throws on a dangling symlink.
- `plugin/hooks/stop-gate.mjs`: exits 0 if `input.stop_hook_active` (so it blocks at most once in a
  row), runs `runCt(ct, ["gate-status", "--json"], where.root, 60_000)`, parses the last line, and
  `process.exit(0)` on a parse failure. It blocks by printing `{"decision":"block","reason":…}`.
- `plugin/hooks/session-start.mjs`: imports `findCt, layout, projectRoot, runCt` from `./lib.mjs`;
  does not read stdin today. `plugin/hooks/post-edit.mjs` reads stdin through `readInput()`.
- `plugin/hooks/lib.mjs`: the shared helpers. Hooks are plain Node ESM with no dependencies, and are
  silent no-ops in repos that do not use Continuity.
- Every Claude Code hook receives JSON on stdin that includes a `session_id` string. A Stop hook may
  print `{"systemMessage":"…"}` to show the user a note without blocking.
- This repo's own sessions use `.claude/hooks/session-start.sh`, not the plugin's SessionStart hook,
  but do use the plugin's `post-edit.mjs` and `stop-gate.mjs`. So the base commit must also be
  recorded by `post-edit.mjs` when it is missing.
- The plugin and the installed `ct` can differ in version. The published `ct` 0.1.0 ignores unknown
  flags, so passing a new one to it is harmless.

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

**In scope**: `src/cli/commands/gate-status.ts`, `plugin/hooks/lib.mjs`,
`plugin/hooks/session-start.mjs`, `plugin/hooks/post-edit.mjs`, `plugin/hooks/stop-gate.mjs`,
`tests/hooks.test.ts` (create).

**Out of scope**: `.claude/` (session configuration; do not edit), `plugin/hooks/hooks.json`,
`src/cli/lib/store.ts`, `src/build/hash.ts` (another plan), `src/cli/lib/args.ts`.

## Git workflow

- Work on the branch your worktree is on. One commit per logical unit.
- Message style, from `git log`: `Area: what is now true`, e.g. `CLI: a --json document reaches a pipe whole`, `Gate: a check records only the sources it audited`.
- Do NOT push or open a PR. Do NOT add model names to commits or code.

## Steps

### Step 1: `ct gate-status --since <commit>`

Let `gateStates(since?: string)` also add projects changed by commits made here after `since`:

- Accept only `/^[0-9a-f]{7,64}$/`; otherwise throw `UsageError` (from `../lib/args.js`) in the command.
- Use `git log --format= --name-only -z --no-merges --fixed-strings --committer=<email> <since>..HEAD -- PROJECTS_DIR`.
  Get the email from `git var GIT_COMMITTER_IDENT` (the text between `<` and `>`); if that fails or
  is empty, leave the filter out. The filter keeps a teammate's pulled work from blocking this
  session; explain that in the comment.
- Paths are relative to the repo's top level, as for porcelain. Reuse one helper for both sources to
  turn a path into a slug, with the same skip rules. Tolerate empty entries and stray newlines.
- If the log fails (unknown commit after a rewritten history or shallow clone), keep the uncommitted result.
- A project deleted since is skipped by the existing `storyboard.json` check.

Wrap the per-slug work in try/catch: on an error push
`{ slug, dirty: true, passing: false, reason: "could not be read: <message>" }`.
Update `usage`, `summary` and the doc comments (`GateState.dirty` now means changed in this session or checkout).

**Verify**: `pnpm typecheck` → 0; `npx ct gate-status --json --since $(git rev-parse HEAD)` → `[]`.

### Step 2: Record where the session started

In `lib.mjs` add `sessionBase(sessionId, root)` (read) and `recordSessionBase(sessionId, root)` (write).
Store one small file per session in `join(os.tmpdir(), "continuity-sessions")`, named by a sha256 of
`root + "\0" + sessionId` (never put the raw id in a path), containing `git rev-parse HEAD` run in `root`.
Do not overwrite an existing file, so a resumed session keeps its original base (use the `wx` flag).
Every failure (no session id, no git, no commits yet, read-only tmp) is swallowed: hooks must never break a session.

- `session-start.mjs`: read stdin with `readInput()` and record **after** the check that this is a
  Continuity repo and before anything slow. `readInput` waits for stdin to end; Claude Code always closes it.
- `post-edit.mjs`: record after its "is this a Continuity repo" check, before the path filter.

### Step 3: Use it in the Stop hook

`stop-gate.mjs`: pass `--since=<base>` when a base exists. If the output cannot be parsed, print
`{"systemMessage":"Continuity: the stop gate could not run, so nothing was verified. Run npx ct check <project>."}`
plus the last line of stderr if any, and exit 0. Still silent when `ct` ran and nothing is failing.
Update the header comment: it fails open, but says so. Note that `gate-status` exits 1 when something fails, so do not treat the status alone as a failure to run.

**Verify**: `node --check plugin/hooks/lib.mjs && node --check plugin/hooks/session-start.mjs && node --check plugin/hooks/post-edit.mjs && node --check plugin/hooks/stop-gate.mjs` → no output.

### Step 4: Tests, in `tests/hooks.test.ts`

Follow `tests/init.test.ts` (throwaway repo in `mkdtempSync`, `spawnSync(process.execPath, …)`, cleanup
in `afterAll`). Set up: `git init`, `continuity.json` (`{}`), `.gitignore` with `build/`,
`node_modules` and `projects/*/.continuity/`, `node_modules/.bin/ct` as a symlink to this repo's
`bin/ct.mjs`, an initial commit, then a project made with `ct new`. Pass
`CLAUDE_PROJECT_DIR` and `CT_ROOT` as the repo and a unique `TMPDIR`; set git identity with
`git -c user.name=… -c user.email=…@example.com` or repo config. Cases:

1. uncommitted, unchecked project → `decision: "block"` naming the slug;
2. SessionStart, then the project is committed → still blocks;
3. as 2, but the base was recorded only by `post-edit.mjs` → still blocks;
4. as 2, with a passing gate recorded for the current sources → no output. Record it with a small
   script run by tsx under `CT_ROOT` that calls `recordCheck(slug, sourceHash(slug).combined, [])`, not with a browser;
5. a commit by another committer email after the base → no output;
6. `stop_hook_active: true` → no output;
7. two projects, one with a truncated `.continuity/state.json` → blocks and names the broken one;
8. `gate-status` output unusable (point `.bin/ct` at a script that prints garbage) → `systemMessage`, exit 0;
9. a repo without Continuity → all three hooks print nothing and exit 0.

**Verify**: `npx vitest run tests/hooks.test.ts` → all pass; then `pnpm verify` → exit 0.

## Done criteria

- [ ] `pnpm verify` exits 0 with the nine cases above present
- [ ] Case 2 fails if `--since` is not passed (check by temporarily removing it)
- [ ] `git status` shows only in-scope files; no session file is written inside the repo

## STOP conditions

- The hook input has no usable `session_id` in your tests' model of it, or recording needs an edit to `.claude/` or `hooks.json`.
- Blocking correctly appears to need more than one block per stop.

## Maintenance notes

- Known limits: commits made by a different identity than the current git config are not covered,
  and a cleared temp dir falls back to the old behaviour.
- When `ct` rejects unknown flags (plan 016), `since` must be declared there.
