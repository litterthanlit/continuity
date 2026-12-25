# Plan 013: `ct check` never reports a pass for a browser audit that did not run

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving on. If
> anything in "STOP conditions" occurs, stop and report; do not improvise. When
> done, update this plan's row in `plans/README.md`, unless a reviewer
> dispatched you and told you they maintain the index.
>
> **Drift check (run first)**: `git diff --stat 0085ceb..HEAD -- src/cli/lib/check.ts src/cli/lib/project.ts src/cli/commands/lint.ts tests`
> On a mismatch with "Current state", STOP.

## Status

- **Priority**: P1 · **Effort**: S · **Risk**: LOW · **Depends on**: none · **Category**: bug
- **Planned at**: commit `0085ceb`, 2026-12-24

## Why this matters

`ct check` is the product's gate: the Stop hook and `ct release` trust its record. When
HyperFrames cannot run its audit it prints `{"ok":false,"error":"Command failed"}`. That is valid
JSON with no sections, so `hfCheck` turns it into zero findings and the gate is recorded as passed:
layout, overlap and contrast were never looked at. The real trigger is a build directory rewritten
mid-check: `buildProject` deletes and recreates `build/<slug>`, and the edit hook runs
`ct lint <slug> --fast` after every edit. After this plan the gate fails closed, and the hook's
fast lint no longer touches the build directory.

## Current state

- `src/cli/lib/check.ts`: `hfCheck` runs HyperFrames and maps its report to findings.

  ```ts
  // check.ts:27-34
  interface HfCheck {
    ok: boolean;
    browserSkipped: boolean;
    runtime?: HfSection;
    layout?: HfSection;
    motion?: HfSection;
    contrast?: HfSection;
  }
  // check.ts:63-79
  const r = await runHf(args, { timeoutMs: 10 * 60_000 });
  let j: HfCheck;
  try {
    j = parseJsonOutput<HfCheck>(r.stdout);
  } catch {
    return {
      findings: [{ source: "check", rule: "check-crashed", severity: "error", message: `hyperframes check produced no report:\n${(r.stdout + r.stderr).slice(-1500)}` }],
      raw: null,
    };
  }
  ...
  if (j.browserSkipped) {
    findings.push({ source: "check", rule: "browser-skipped", severity: "error", message: "..." });
  }
  ```

- A **good** report from the pinned HyperFrames 0.8.140 always has the keys `ok, strict,
  browserSkipped, lint, runtime, layout, motion, contrast, hdr, snapshots, _meta`, and `runtime`,
  `layout`, `motion` and `contrast` are objects each with a `findings` array. This also holds when
  `browserSkipped` is true (the sections are empty placeholders). An **error envelope** has only
  `ok`, `error` and `_meta`.
- `src/cli/lib/project.ts:39-62`: `buildFor(slug, scene)` calls `buildProject(slug, …)`;
  `buildAndLint(slug, { hf, scene })` calls it, then `hfLint(build.dir)` when `hf !== false`.
- `src/build/build.ts:611`: `if (!write) return result;`. `buildProject(slug, { write: false })`
  computes every finding and skips emitting files. Tests already use it.
- Callers of `buildAndLint`: `commands/check.ts:23` (needs files), `commands/render.ts:31` and
  `commands/campaign.ts:22` (pass `hf: false` **but need the emitted files**), and
  `commands/lint.ts:35`: `buildAndLint(slug, { hf: !flagBool(a, "fast"), scene: sceneFlag(a) })`.
  So "no files" must be its own option, not implied by `hf: false`.
- Comment style: a short doc comment saying *why*, as in `src/cli/lib/store.ts`.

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

**In scope**: `src/cli/lib/check.ts`, `src/cli/lib/project.ts`, `src/cli/commands/lint.ts`,
`tests/hf-check.test.ts` (create), `tests/cli.test.ts` (add a case).

**Out of scope**: `src/build/build.ts` (no lock or temp-dir rename here; deferred),
`src/cli/commands/{render,campaign,check}.ts`, `plugin/hooks/` (another plan edits these),
anything under `node_modules`.

## Git workflow

- Work on the branch your worktree is on. One commit per logical unit.
- Message style, from `git log`: `Area: what is now true`, e.g. `CLI: a --json document reaches a pipe whole`, `Gate: a check records only the sources it audited`.
- Do NOT push or open a PR. Do NOT add model names to commits or code.

## Steps

### Step 1: Classify the report in one exported pure function

In `check.ts` add and export `auditFailure(j: unknown): string | undefined`: it returns why the
report is not a completed audit, or `undefined` when it is. It is a failure when `j` is not an
object, when `j.error` is set (include that text), or when any of `runtime`, `layout`, `motion`,
`contrast` is missing or has no `findings` array (name the missing sections). Do not judge by
`j.ok` or the exit code: both are false/non-zero for a completed audit that found defects.

In `hfCheck`, right after parsing, if `auditFailure(j)` returns a reason, return a single
`check-crashed` **error** finding: say that the browser audit did not run, so layout and contrast
are unknown, not clean; include the reason and the last 1500 characters of stderr if any; set
`suggestion` to run `npx ct check <slug>` again and say that another `ct` command may have
rebuilt the project meanwhile. Return `raw: j`. Keep the existing no-JSON and `browserSkipped` paths.

**Verify**: `pnpm typecheck` → exit 0.

### Step 2: The fast lint does not write the build directory

Add `write?: boolean` to `buildAndLint`'s options (default true) and pass it through `buildFor` to
`buildProject`. HyperFrames lint reads the emitted files, so when `write` is false skip `hfLint`
too. In `lint.ts`, pass `write: !fast`. Update the `--fast` usage line to say it writes no build.

**Verify**: `rm -rf build/_smoke && npx ct lint _smoke --fast; ls build/_smoke` → lint prints 0
errors and `ls` fails with "No such file or directory". Then `npx ct lint _smoke && ls build/_smoke/index.html` → the file exists.

### Step 3: Tests

`tests/hf-check.test.ts`: unit cases for `auditFailure`: the envelope
`{ ok: false, error: "Command failed", _meta: {} }` → a reason containing "Command failed"; a report
missing `contrast` → a reason naming `contrast`; a full report with `ok: false` and findings →
`undefined`; a full report with `browserSkipped: true` → `undefined`; `null` → a reason.
Then one integration case with no browser needed: build `_smoke` with `buildProject("_smoke", { outDir: <mkdtemp dir>/_smoke })`,
delete its `index.html`, call `hfCheck(build)`, and expect exactly one finding with rule
`check-crashed` and severity `error`. (`assertDisposable` in `build.ts` limits what `outDir` may be;
if a temp dir is refused, use `buildDir("_smoke~hf-check")` from `src/paths.ts` and remove it afterwards.)

`tests/cli.test.ts`: `ct lint _smoke --fast` leaves an existing build alone. Write a marker file
into the build dir after a full `ct lint _smoke`, run the fast lint, and expect the marker to remain.
Vitest runs files in parallel; use a project whose build directory no other test file writes
(check with `grep -rn`), so the marker cannot be removed by a neighbour.

**Verify**: `npx vitest run tests/hf-check.test.ts tests/cli.test.ts` → all pass. Then prove the
test detects the bug: `git stash push src/cli/lib/check.ts` makes the integration case fail;
`git stash pop`.

### Step 4: Full verification

**Verify**: `pnpm verify` → exit 0, and the browser suite → all pass.

## Done criteria

- [ ] `pnpm verify` and the browser suite exit 0
- [ ] A build without `index.html` yields one `check-crashed` error from `hfCheck`
- [ ] `ct lint <p> --fast` does not create or change `build/<p>`
- [ ] `git status` shows only in-scope files

## STOP conditions

- A healthy project's `ct check` now reports `check-crashed` (the report shape assumption is wrong).
- Something reads `build/<slug>` after `ct lint --fast` and breaks.
- The excerpts do not match the code.

## Maintenance notes

- When HyperFrames is upgraded, re-check the four section names; a rename will fail closed, loudly.
- Deferred: two full commands on one project can still collide (now an error, not a false pass).
  Building into a temp dir and renaming, or a per-build lock, would remove the collision.
