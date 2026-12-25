# Plan 024: See how alike two films are

> **Executor instructions**: Read the whole plan first. Work test-first: write the named tests, watch
> them fail for the stated reason, then implement. Run each verification and confirm the result
> before moving on. If a STOP condition occurs, stop and report. The reviewer maintains
> `plans/README.md`; do not edit it.
>
> **Drift check**: open every file named under "Current state". If the code no longer matches the
> description, and an earlier plan in this stack does not explain it, that is a STOP condition.

## Status

- **Priority**: P1 · **Effort**: M · **Risk**: LOW
- **Depends on**: none (merge before 022)
- **Planned at**: commit `7ab02a1` + earlier plans in this stack, 2026-12-25

## Why this matters

The owner's test for the studio is films that improve "without becoming repetitive", and nothing measures repetition. After this plan `ct similar` compares a film's
structure with earlier ones and says what they share. It advises. It never blocks, and it is not a quality score.

## Current state

- `buildProject(slug, { write: false })` (`src/build/build.ts`) returns `storyboard`, `timeline` (scenes with `start`, `duration`, `beats`, `tweens`), and `elements` (`ElementInfo`: `id`, `scene`, `role`, `ui`, `decor`, `ownText`) with no browser.
- `Tween` (`src/motion/types.ts`): `target`, `start`, `duration`, `easeName`, `props`, `split`, `stagger`, `preset`. Camera tweens target `<scene>.camera`.
- `Storyboard` scenes: `transition?.type`, `register`, `elements[].anchor` on a 6×6 grid (A–F, 1–6). Not every film lists elements: `projects/kora` has none.
- Commands are listed in `src/cli/commands/index.ts`; MCP tools in `src/mcp/tools.ts`; tool names in `src/mcp/prompts.ts:14` and `tests/mcp.test.ts`.

## Scope

Create `src/cli/lib/similar.ts`, `src/cli/commands/similar.ts`, `tests/similar.test.ts`; modify `commands/index.ts`, `src/mcp/tools.ts`, `src/mcp/prompts.ts` (tool list only), `tests/mcp.test.ts` (name list), the command lists in `CLAUDE.md` and `README.md`.
Not `check`, not `lint`, not `release`, no findings, no plugin workflow changes.

## Design

```ts
export interface Fingerprint {
  opening: string[]; structure: number[]; joins: string[]; moves: Record<string, number>; framing: string[][];
}
export interface Likeness { overall: number; opening: number; structure: number; joins: number; moves: number; framing: number | null }
export function fingerprint(b: BuildResult): Fingerprint;
export function likeness(a: Fingerprint, b: Fingerprint): Likeness;     // symmetric, each part 0–1
export function describe(other: string, l: Likeness): string;           // one plain sentence
```

- `opening`: from the first scene, sorted set of: roles present (`role:headline`…, from storyboard elements, else from `elements`), presets used (`move:maskUp`), whether the camera moves (`camera:push|pull|pan|still`), `register:<r>`, `ui` when any element is UI, and the join out of it.
- `structure`: each scene's share of the film, resampled to 12 equal steps of cumulative scene boundaries, plus scene count compared separately. Part score: the mean of `1 - min(1, 4 × mean absolute difference)` and `min(count)/max(count)`.
- `joins`: the ordered transition types with `cut` for none. Score: 1 − edit distance / longer length; 1 when both films have a single scene.
- `moves`: for each preset (or `prop:<main prop>` for a raw tween), its share of all non-camera tweens. Score: the sum over keys of the smaller share.
- `framing`: per scene, the grid cells covered by its anchored elements with a non-decor role. Score: resample both films to the longer scene count by nearest index, average the Jaccard overlap. `null` when either film anchors nothing; then the other parts are reweighted.
- Weights: opening 0.25, structure 0.15, joins 0.15, moves 0.25, framing 0.2. Copy, colour, theme, assets, brand and sound take no part. Round to 2 decimals on output only.
- `ct similar <project> [--against a,b] [--top 3]`. Default pool: every other project folder with a `storyboard.json`, except names starting with `_`, `bench-` folders unless the project itself is one, and copies derived from this project
  (`<slug>-trial-…`, `<slug>-campaign-…`, and the reverse). A pool film that does not build is skipped and named. The project itself not building → exit 1. Unknown `--against` name → `UsageError`. An empty pool says there is nothing to compare with, exit 0.
- Output, highest first: `0.48  example-type   opens the same way; similar moves`, then `Advice only: high likeness is not a fault, and a series may want it. These numbers are not yet calibrated against a person's eye.`
  `describe` names parts ≥ 0.7: opening `opens the same way`, structure `same pacing`, joins `same joins`, moves `similar moves`, framing `similar framing`; none → `little in common`.
- `emitResult({ slug, compared, skipped, matches: [{ slug, ...likeness, says }] })`. Exit 0 whatever the scores.
- MCP tool `similar` `{ slug, against?: slug[], top? }`, `readOnlyHint: true`.

## Steps

1. `tests/similar.test.ts`: `"a copy scores 1 in every part"`; `"it reads the same in both directions"`; `"recolouring and rewording barely change it"` (copy of `projects/example-type` in a temp root with the other theme and changed copy → overall ≥ 0.95);
   `"changing the opening changes the opening"`; `"unlike films score lower than like ones"`: `example-launch` vs `example-type` above `example-launch` vs `tempo`, and above `example-type` vs `kora`;
   `"a film with no anchors is still compared"` (`kora`, framing null, overall finite); `"a film that does not build is named, not fatal"`; `"a high score does not fail"` (exit 0); `"trial and campaign copies are left out"`.
   Unit tests may build the repo's own films with `write: false`; never write into `projects/`.
2. Implement library, command, MCP, docs. `pnpm verify`; MCP suite. Commit: `Similar: see how alike two films are`.
3. In your report, print the full matrix for `example-launch example-type example-beat example-logo kora tempo`, so the owner can rank ten pairs by eye.

## Review focus

Division by zero (no tweens, one scene, no elements); a scene with only a camera move; music-timed durations (use the resolved timeline); runtime with 20 projects (builds are about 0.5 s each).

## STOP conditions

- The ordering test cannot pass without tuning weights to the films by name. Report the matrix instead of fitting it.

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
