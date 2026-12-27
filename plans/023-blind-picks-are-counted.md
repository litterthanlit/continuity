# Plan 023: Blind picks are stored and counted honestly

> **Executor instructions**: Read the whole plan first. Work test-first: write the named tests, watch
> them fail for the stated reason, then implement. Run each verification and confirm the result
> before moving on. If a STOP condition occurs, stop and report. The reviewer maintains
> `plans/README.md`; do not edit it.
>
> **Drift check**: open every file named under "Current state". If the code no longer matches the
> description, and an earlier plan in this stack does not explain it, that is a STOP condition.

## Status

- **Priority**: P1 · **Effort**: M · **Risk**: LOW
- **Depends on**: none (only touches `bench/`)
- **Planned at**: commit `7ab02a1` + earlier plans in this stack, 2026-12-25

## Why this matters

The bench builds blind A/B video packs but stores no answer, and nothing stops three wins out of four being read as proof (two identical systems do that 31% of the time).
After this plan a person's picks are stored before the key is revealed, same-against-same runs are supported, failed runs stay in the count, and the tally states the odds of luck.

## Current state

- `bench/run.ts` holds everything and calls `main()` on import, so it cannot be tested. `compare <a> <b>` pairs briefs in trial order, makes `out/judge-XXXX/pass-1|2/{A,B}.mp4`
  (pass 2 reversed), and writes `key.json` inside the same folder it tells you to share. Pairs with a missing video are only logged.
- `runBrief` spawns `claude -p …`; `PROJECT_ALLOW` exists because project permissions are ignored in an untrusted checkout. `BriefResult` has `revision`, `model`, `artifactDigest`.
- `out/` is gitignored. `bench/results/*.json` is committed. `bench/rubric.md` documents the bench. The repository is public.

## Scope

Modify `bench/run.ts`, `bench/rubric.md`; create `bench/judge.ts` (pure functions, no side effects on import), `tests/bench.test.ts`. Nothing in `src/`, no paid run, no `claude` call in tests.

## Design

`bench/judge.ts`:

```ts
export type Choice = "A" | "B" | "tie" | "neither";
export type Outcome = "left" | "right" | "tie" | "neither";
export interface Pair { id: string; brief: string; trial: number; left?: string; right?: string; missing?: "left" | "right" | "both"; }   // digests of the two videos
export interface Comparison { id: string; at: string; kind: "change" | "same"; left: RunRef; right: RunRef; pairs: Pair[] }
export interface RunRef { run: string; revision?: string; model?: string }
export interface Judgement { comparison: string; pair: string; pass: 1 | 2; choice: Choice; at: string }
export function claudeArgs(prompt: string, allow: string[], deny: string[], model?: string): string[];
export function outcomeOf(first: Outcome | undefined, second: Outcome | undefined): Outcome | undefined;
export function luck(wins: number, losses: number): number;
export function tally(c: Comparison, picks: { pair: string; outcome?: Outcome }[]): Tally;
```

- `luck(w, l)`: one-sided sign test, the sum for k from w to n = w + l of C(n, k) / 2^n; 1 when n is 0. Exact values: `luck(3,1) = 0.3125`, `luck(4,0) = 0.0625`, `luck(8,2) = 0.0546875`, `luck(10,2) = 0.019287109375`.
- `outcomeOf`: two passes that agree give that outcome; two that differ give `tie`; one alone gives itself.
- `Tally` = `{ kind, briefs, judged, left, right, ties, neither, unjudged, missingLeft, missingRight, luck, decision }`. `briefs` counts every pair, failures included.
  `decision` for `same`: `"natural variation only"`. For `change`: `"right is better"` only when `judged >= 10 && right >= 8`, `"left is better"` by the same rule, else `"not proven"`.
  A missing video is never a win for the other side; the summary prints it on its own line.
- Commands: `compare <runA> <runB>` and `compare <runA> --self` (pairs trial 1 with 2, 3 with 4 of the same brief within one run; an odd one out is reported). `kind` is `same` for `--self`, or when both sides have the same known revision and model.
  Trial comes from a new `trial` field on `BriefResult`; for older files, from the order of repeats of a brief.
- A comparison gets id `cmp-<timestamp>`. Packs are `out/judge/<cmp>/<pair>/pass-1|2/{A,B}.mp4`. Keys go to `out/judge-keys/<cmp>/<pair>.json`, outside what is shared. Pair ids are `p1`, `p2`…; pair ids and paths printed for judging name the brief but never a run.
  The comparison itself, without the A/B key, goes to `bench/results/<cmp>.json`. `summary` must still accept only run files.
- `judge <cmp> <pair> --pass 1|2 --pick A|B|tie|neither [--note "…"]`: refuses an unknown pair, a missing pack and a second pick for the same pass (a pick is final). It verifies that the two videos still match the recorded digests, resolves the
  choice through the key, and appends `{ comparison, pair, pass, choice, outcome, at }` to `bench/results/<cmp>.picks.jsonl`. It prints `recorded` and does not say which run won. Notes are private: they go to `out/judge/<cmp>/notes.jsonl`, and the command says so.
- `tally <cmp>` prints counts, luck as a percentage with one decimal, the decision, and `n of m pairs judged`. Which side is which run appears only once every judgeable pair has at least one pick; before that it prints progress only.
- Container metadata could reveal a run, so packs are made with `ffmpeg -v error -i <src> -map 0 -c copy -map_metadata -1 -fflags +bitexact <dst>` (streams unchanged). Verify originals by the recorded digest before copying, and record the packed files' digests in the key for `judge` to check.
- Isolation: `claudeArgs` adds `--setting-sources project`, and the spawn env sets `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`, so a person's own settings, plugins or memory cannot tilt a run. Results record `claudeVersion` and `isolated: true`.
- `rubric.md`: the four steps (same against same; four briefs as a process check; ten pairs to decide; what each number means), and that quality scores, technical results and originality are reported apart.

## Steps

1. `tests/bench.test.ts`: `luck` values above; `outcomeOf` table; tally cases (3–1 → `not proven`; 8–2 of 10 → decided; 8–0 of 8 → `not proven`; `same` never decides; two failed runs → `briefs` 10, `judged` 8);
   `claudeArgs` contains the isolation flag and keeps allow and deny lists; and a file-level test with two tiny ffmpeg-made MP4s in a temp folder covering compare → judge → tally: the shared folder has no `key.json` and no run id in any name, the note
   is in no file under `bench/results`, a second pick on a pass is refused, a swapped video is refused, `tally` hides the sides until all pairs are judged.
   Make the paths injectable (`--results` and `--out` are not needed: pass directories to functions in `judge.ts`, or read env `BENCH_RESULTS` and `BENCH_OUT`).
2. Implement; keep `run`, `list` and `summary` working (`pnpm bench summary 202611041020` prints the same table as before).
3. `pnpm verify`. Commit: `Bench: blind picks are stored, and luck is stated`.

## Review focus

Old results without `revision` or `model` are not `same`; `neither` counts as judged, not as a win; percentage rounding never shows `0.0%` for a non-zero value; the six committed result files still load.

## STOP conditions

- `claude --help` does not list `--setting-sources`.
- Existing committed results would need editing.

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
