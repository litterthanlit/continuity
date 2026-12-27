# Plan 019: A new score never destroys an old review

> **Executor instructions**: Read the whole plan first. Work test-first: write the named tests, watch
> them fail for the stated reason, then implement. Run each verification and confirm the result
> before moving on. If a STOP condition occurs, stop and report. The reviewer maintains
> `plans/README.md`; do not edit it.
>
> **Drift check**: open every file named under "Current state". If the code no longer matches the
> description, and an earlier plan in this stack does not explain it, that is a STOP condition.

## Status

- **Priority**: P1 · **Effort**: M · **Risk**: MED
- **Depends on**: 018
- **Planned at**: commit `7ab02a1` + earlier plans in this stack, 2026-12-25

## Why this matters

Three confirmed defects in `ct score`. (1) It saves the new scores before copying `--file`, so a missing
file fails the command after the old scores are gone. (2) One `critique.md` per iteration: a second review
overwrites the first. (3) It calls `currentIteration()`, which creates an iteration when sources changed,
so a score can land on a cut nobody reviewed. After this plan each review is its own unchanging record
tied to the cut it judged.

## Current state

- `src/cli/commands/iterate.ts` `score.run`: order is `currentIteration` → `updateIteration` → `copyFileSync(file, critique.md)` →
  a second, unlocked `readState`/`writeState` that sets or clears `best`.
- `src/cli/lib/store.ts`: private `withStateLock` (not re-entrant: `updateIteration` and `currentIteration` take it, so never
  call them inside it); `iterationForHash(state, hash)` finds the newest iteration for a hash.
- `src/cli/lib/review.ts` `validReview(slug, dir, hash)` returns the `review.json` evidence when it still matches.
- `src/cli/commands/release.ts` reads `it.scores`, `it.review`; `src/cli/lib/report.ts` (018) takes the critique text.
- `src/cli/commands/status.ts` lists iterations. `tests/mcp.test.ts` scores a reviewed draft, then expects a score with
  playback to fail once `brief.md` changes.

## Scope

Modify `src/cli/commands/iterate.ts` (`score` only), `src/cli/lib/store.ts`, `src/cli/commands/status.ts`,
`src/cli/commands/report.ts` (where the critique is read), `src/mcp/tools.ts` (`score` input only); create
`src/cli/lib/reviews.ts`, `tests/reviews.test.ts`. Out of scope: `verdict`, `release.ts`, `plugin/`, hashing.

## Design

`src/cli/lib/store.ts` gains one export: `updateState<T>(slug: string, fn: (state: ProjectState) => T): T`, which reads,
runs `fn` and writes under the lock. If `fn` throws, nothing is written.

`src/cli/lib/reviews.ts`:

```ts
export interface ReviewRecord {
  id: string;                 // "001", "002"… per iteration
  at: string; iteration: number; hash: string;
  scores: Record<string, number>;          // with mean
  playback?: Playback; note?: string;
  cut?: { digest: string; editorial: string; draft: boolean };   // the video judged, when ct review evidence is valid
  critique: string | null;    // file name beside the record ("001.md") or null
}
export type Standing = "current" | "earlier cut" | "brief changed" | "no video reviewed" | "superseded";
export function addReview(slug: string, n: number, r: Omit<ReviewRecord, "id" | "critique">, critique?: string): ReviewRecord;
export function listReviews(slug: string, n: number): ReviewRecord[];             // oldest first
export function latestCritique(slug: string, n: number): string | undefined;      // newest record's; legacy critique.md when no records exist
export function standing(slug: string, r: ReviewRecord, it: IterationRecord, newest: boolean): Standing;
```

- Files: `.continuity/iterations/NNN/reviews/001.json` and `001.md`. Written with exclusive create (`wx`), Markdown first.
  Nothing ever rewrites them. `score` stops writing `critique.md`; old ones are still read.
- `latestCritique` returns undefined when the newest record has no critique. It must not fall back to an older review's text.
- `standing` checks in this order: not the newest → `superseded`; no `cut` → `no video reviewed`; `editorial` differs from
  `editorialHash(slug)` → `brief changed`; digest differs from `it.render?.digest` or `it.hash` is not the current source hash →
  `earlier cut`; else `current`.
- `score` order: parse everything, read `--file` (missing, unreadable or blank → `UsageError`; `--file` with `--critique` → `UsageError`),
  choose the iteration, check playback evidence, and only then save. Saving happens in one `updateState` call that adds the
  review, sets `scores`, `review`, `note`, clears `release`, and updates `best` by today's rule.
- Choosing the iteration: `--iteration N` (new number flag, must exist), else `iterationForHash(state, current hash)`. If none matches:
  `UsageError("the sources changed since iteration N was recorded, so no reviewed cut matches them. Run ct check and ct review, or score that cut with --iteration N")`,
  or, with no iterations at all, `"nothing has been checked yet. Run ct check first"`. `score` never creates an iteration.
- Evidence comes from `validReview` on the chosen iteration's own hash. `cut` is recorded whenever it is valid, with or without
  `--playback`. `draft` is `video === "render-draft.mp4"`. The rule that `--playback` needs evidence matching the render stays.
- `note` is the new note or undefined on the record. On the iteration keep today's fallback to the previous note.
- `emitResult` adds `review: id` and `critique: path | null`.
- `status`: each iteration in the result gains `reviews: (ReviewRecord & { standing, file: path | null })[]`; the text output prints one dim
  line per review: `review 002 · mean 4.2 · final · current`.
- MCP `score` gains optional `iteration`.

## Steps

1. `tests/reviews.test.ts` (store in a temp root, plus spawned `ct score` with `CT_ROOT`; scoring needs no browser once an
   iteration exists: create it with `recordCheck`). Tests:
   - `"a missing critique file changes nothing"`: score 4s, then score 1s with `--file nope.md` → exit 2, `state.json` byte-identical, one review.
   - `"a second review leaves the first readable"`: two scores with different critiques → both `.md` files intact, `latestCritique` is the second.
   - `"a review without a critique does not borrow the last one's"`.
   - `"a score never lands on sources nobody checked"`: edit a scene, score → exit 2, iteration count unchanged; the same with `--iteration 1` succeeds and is recorded on 1.
   - `"draft and final reviews of one version are both kept"`: fake `render-draft.mp4`/`render.mp4` with matching `review.json` (any bytes; `digest()` hashes them) → `cut.draft` true then false; standings `superseded` and `current`.
   - `"changing the brief makes a review say so"`.
   - `"an old iteration's critique.md is still read"`.
   - `"reviews saved at once are all kept"`: 8 parallel `ct score` processes → ids 001–008, valid JSON state.
2. Implement; then adjust `report.ts` to use `latestCritique`. 018's tests still pass.
3. `pnpm verify` and the MCP suite pass. Commit: `Score: each review is its own record, tied to the cut it judged`.

## Review focus

Lock re-entrancy (a deadlock shows as a 60 s hang); a crash between the review file and `state.json` leaving an orphan that blocks the
next id (choose the next id from the files present); `best` cleared or set exactly as before; undo to an older hash; `release` still blocked for a stale digest.

## STOP conditions

- `release.ts` or the bench would need changes to keep working.
- An existing MCP or slow test relied on `score` creating an iteration.

## House rules (all plans in this stack)

- TypeScript ESM, imports end in `.js`. Match the terse style and comment density of the file you edit.
- `UsageError` (exit 2) for bad input, `Error` (exit 1) for a failed operation. Every command declares
  its `flags` and `positionals`, and reports with `emitResult()`. MCP tools in `src/mcp/tools.ts` spawn `ct`.
- Tests that touch the store set `CT_ROOT` to a temp folder before a dynamic import of `src/`; copy the
  setup of `tests/store.test.ts`. CLI tests spawn `bin/ct.mjs`; copy `tests/cli.test.ts`. A CLI test on
  a temp workspace passes `CT_ROOT` in the child's env.
- Agent docs live in `plugin/` (`.claude/` holds symlinks). Never edit `build/`.
- Never skip, loosen or delete a test. No new dependencies. Do not touch files outside Scope.

| Purpose | Command | Expected |
|---|---|---|
| One test file | `npx vitest run tests/<file>` | all pass |
| Everything | `pnpm verify` | exit 0 |
| MCP suite (when `src/mcp/` changed) | `CT_SLOW=1 npx vitest run tests/mcp.test.ts` | all pass |
