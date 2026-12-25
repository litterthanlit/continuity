# Plan 015: `ct restore` brings back every source file the hash covers

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving on. If
> anything in "STOP conditions" occurs, stop and report; do not improvise. When
> done, update this plan's row in `plans/README.md`, unless a reviewer
> dispatched you and told you they maintain the index.
>
> **Drift check (run first)**: `git diff --stat 0085ceb..HEAD -- src/cli/lib/store.ts src/build/hash.ts src/cli/commands/iterate.ts tests/store.test.ts`
> On a mismatch with "Current state", STOP.

## Status

- **Priority**: P1 · **Effort**: S · **Risk**: MED (restore deletes files) · **Depends on**: none · **Category**: bug
- **Planned at**: commit `0085ceb`, 2026-12-24

## Why this matters

"Keep the best" is `ct restore <slug> best`. The source hash covers every non-`.md` file of a
project, but snapshots copy a fixed list of eight names. Files outside it (Tempo's
`sound-6s.json`, a `shared/` folder, music outside `assets/`) are neither saved nor restored:
`ct restore` prints success, leaves the newer file in place, and the project no longer matches the
iteration, so its gate, scores and release detach. The overwritten version is lost for good.

## Current state

- `src/build/hash.ts`: `const SKIP = new Set([".continuity", "node_modules", ".DS_Store"]);` (private);
  `sourceHash(slug, dir = projectDir(slug))` returns `{ project, engine, combined }`; `project` hashes
  every file under `dir` except names in SKIP and files ending `.md`, with paths relative to `dir`,
  so a snapshot directory hashes like the original.
- `src/cli/lib/store.ts:87`:

  ```ts
  const SNAPSHOT = ["storyboard.json", "campaign.json", "direction.json", "sound.json", "scenes", "lib", "theme.ts", "assets"];
  ...
  // currentIterationUnlocked
  mkdirSync(join(dir, "src"), { recursive: true });
  for (const name of SNAPSHOT) {
    const from = join(projectDir(slug), name);
    if (existsSync(from)) cpSync(from, join(dir, "src", name), { recursive: true });
  }
  const record: IterationRecord = { n, hash: combined, createdAt: new Date().toISOString() };
  ...
  export function restoreIteration(slug: string, n: number): number {
    const src = join(iterationDir(slug, n), "src");
    if (!existsSync(src)) throw new Error(`iteration ${n} has no source snapshot`);
    const saved = currentIteration(slug).n;
    for (const name of SNAPSHOT) {
      const to = join(projectDir(slug), name);
      const from = join(src, name);
      if (existsSync(to)) rmSync(to, { recursive: true, force: true });
      if (existsSync(from)) cpSync(from, to, { recursive: true });
    }
    return saved;
  }
  ```

- `src/cli/commands/iterate.ts:88-103`: the `restore` command calls `restoreIteration`, emits
  `{ restored: n, saved }` and prints `restored iteration N sources … (what was there is kept as iteration M)`.
- An earlier fix guarantees that what is on disk is saved as an iteration before it is replaced. Keep that.
- Top-level entries are copied and removed whole on purpose: `rmSync` on a symlinked `assets` removes
  the link, not the target. Do not walk into directories and delete files one by one.
- `*.md` at the top level (brief, treatment) is not hashed and must stay untouched by restore.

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

**In scope**: `src/cli/lib/store.ts`, `src/build/hash.ts` (exports only; the hash value must not
change), `src/cli/commands/iterate.ts` (only the `restore` command), `tests/store.test.ts`.

**Out of scope**: what the hash covers (adding `src/spec` is a separate finding),
`src/cli/lib/campaign.ts`, `src/mcp/files.ts`, disk usage of snapshots.

## Git workflow

- Work on the branch your worktree is on. One commit per logical unit.
- Message style, from `git log`: `Area: what is now true`, e.g. `CLI: a --json document reaches a pipe whole`, `Gate: a check records only the sources it audited`.
- Do NOT push or open a PR. Do NOT add model names to commits or code.

## Steps

### Step 1: One definition of a project's source entries

In `hash.ts`, export `sourceEntries(dir: string): string[]`: the sorted top-level names under `dir` that
the hash covers (not in SKIP, not a top-level *file* ending `.md`; a directory whose name ends in
`.md` counts). Return `[]` if `dir` does not exist. A dangling symlink must not throw here (use
`readdirSync(dir, { withFileTypes: true })`).

### Step 2: Snapshot and restore from it

- Snapshot every entry of `sourceEntries(projectDir(slug))`. Mark the record with a new optional field
  `complete?: true` on `IterationRecord`, documented as "the snapshot holds every hashed file;
  absent on iterations recorded by older versions, which kept a fixed list".
- Rename `SNAPSHOT` to `LEGACY_SNAPSHOT` and use it only for iterations without `complete`.
- `restoreIteration` returns `{ saved: number; unsaved: string[] }`. Replace the union of the
  project's current entries and the snapshot's entries. For a legacy iteration, leave entries that are
  outside the legacy list and absent from the snapshot in place, and return them in `unsaved`: that
  iteration never recorded them, so deleting them would break the project.
- For a complete iteration, after copying, compare `sourceHash(slug).project` with
  `sourceHash(slug, src).project` and throw if they differ, naming iteration `saved` as where the
  previous sources are kept.

### Step 3: The command says what it could not restore

In `iterate.ts`, emit `{ restored: n, saved, unsaved }`. When `unsaved` is not empty, print a `warn`
(from `../lib/log.js`) naming the files: iteration N was recorded before they were saved, so they were left as they are.

**Verify**: `pnpm typecheck` → exit 0.

### Step 4: Tests in `tests/store.test.ts`

Update the existing `restoreIteration` uses to the new return shape. The file imports engine code
dynamically on purpose (see its header); keep that. Add:

1. `sound-6s.json` and `shared/layout.ts` are edited, then restored: both hold the first content and
   `sourceHash("demo").combined` equals the restored iteration's hash;
2. a file added after the iteration is removed by the restore, and is present in the `saved` snapshot;
3. `brief.md` is untouched;
4. a legacy iteration (delete `complete` from its record in `state.json` and remove `sound-6s.json` from its
   snapshot) leaves `sound-6s.json` in place and reports it in `unsaved`;
5. `assets` as a symlink to a directory outside the project: restoring leaves that directory's files alone.

**Verify**: `npx vitest run tests/store.test.ts` → all pass; `pnpm verify` → exit 0.

## Done criteria

- [ ] `pnpm verify` exits 0 with the five cases above
- [ ] `sourceHash("_smoke").project` is the same before and after your change (compare with a scratch script; `combined` changes because `src/build` is part of the engine hash)
- [ ] `git status` shows only in-scope files

## STOP conditions

- `sourceHash(...).project` changes for any project.
- Restoring needs to delete anything reached through a symlink.
- Another caller of `restoreIteration` exists besides `iterate.ts` and the tests.

## Maintenance notes

- Anything added to SKIP or the `.md` rule changes both the hash and the snapshot, by design.
- Follow-ups not in this plan: `prepareVariant` (`src/cli/lib/campaign.ts`) and `src/mcp/files.ts` keep their own lists;
  asset copies per iteration are never pruned.
