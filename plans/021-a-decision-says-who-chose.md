# Plan 021: A decision says who chose, and can be a tie

> **Executor instructions**: Read the whole plan first. Work test-first: write the named tests, watch
> them fail for the stated reason, then implement. Run each verification and confirm the result
> before moving on. If a STOP condition occurs, stop and report. The reviewer maintains
> `plans/README.md`; do not edit it.
>
> **Drift check**: open every file named under "Current state". If the code no longer matches the
> description, and an earlier plan in this stack does not explain it, that is a STOP condition.

## Status

- **Priority**: P1 · **Effort**: M · **Risk**: MED
- **Depends on**: 020
- **Planned at**: commit `7ab02a1` + earlier plans in this stack, 2026-12-25

## Why this matters

`ct verdict` must name a winner, accepts an empty reason, and never says whether the owner or an agent chose. It also rewrites `state.json`
outside the lock. Later features learn taste from these records, so an agent's pick must never read as the owner's. After this plan
decisions are lines in an append-only local log, with ties, rejections and deferrals recorded honestly.

## Current state

- `src/cli/commands/iterate.ts` `verdict`: `--winner <n>` equal to `a` or `b`; pushes `{ a, b, winner, reason, at }` to `state.verdicts`;
  promotes `best` when the winner's gate is ok, every axis ≥ 4 and it has no more gate errors than the best.
- Readers of `state.verdicts`: `src/cli/commands/status.ts`, `src/cli/commands/report.ts`. `bench/run.ts` only builds an empty state.
- MCP `verdict` in `src/mcp/tools.ts`. `plugin/skills/critique/SKILL.md` "Pairwise comparison" says to call disagreement a tie, but no tie can be recorded.
  Also `plugin/agents/critic.md` step 8, `plugin/commands/iterate.md` step 6, `src/mcp/prompts.ts`.
- `updateState(slug, fn)` from 019 is the locked read-modify-write. `docs/decisions/0012-*.md` is the ADR style.

## Scope

`src/cli/commands/iterate.ts` (`verdict`, and `compare`'s closing hint), `src/cli/lib/store.ts`, `status.ts`, `report.ts` (command and lib), `src/mcp/tools.ts`, `src/mcp/prompts.ts`,
the plugin files above, `CLAUDE.md` if it shows verdict syntax; create `src/cli/lib/decisions.ts`, `tests/decisions.test.ts`, `docs/decisions/0013-creative-record.md`.

## Design

`.continuity/decisions.jsonl`, one JSON object per line, never rewritten. `src/cli/lib/decisions.ts`:

```ts
export type Who = "owner" | "agent" | "unknown";            // unknown: recorded before this existed
export interface Cut { iteration: number; hash: string; digest?: string }
export interface Pick {
  id: string; at: string; kind: "pick"; by: Who;
  options: [Cut, Cut]; outcome: "a" | "b" | "tie" | "neither" | "later";
  words: string | null;                                      // null: explicitly not given
}
export type Decision = Pick;                                  // plan 022 adds feedback
export function appendDecision(slug: string, d: Omit<Pick, "id" | "at">): Pick;
export function readDecisions(slug: string): { decisions: Decision[]; damaged: number[] };
```

- `appendDecision` runs under the state lock (export `withStateLock`, or a store helper; do not nest it), gives ids `d1`, `d2`… by counting
  lines already in the log, and appends with one write. If the file does not end in a newline, start with one.
- `readDecisions` puts old `state.verdicts` first as picks with ids `v1`…, `by: "unknown"`, `words: reason || null`, hashes looked up by iteration
  (`""` when gone). Unreadable or unknown-kind lines are skipped and their 1-based numbers returned; `status` warns `decisions.jsonl: line 3 is unreadable and was left out`.
- `verdict <project> <a> <b> --winner <n|tie|neither|later> [--by owner|agent] (--reason "…" | --no-reason)`. `winner` becomes a string flag. `--by` defaults to `agent`.
  Missing or blank reason without `--no-reason` → `UsageError("say why with --reason, or --no-reason if none was given")`; both → `UsageError`. `a` equal to `b` → `UsageError`.
- New verdicts go only to the log. Promotion of `best` keeps today's rule, runs in the same locked step, and only for a named winner. Tie, neither and later never change `best`.
  Validate everything before appending.
- `emitResult({ id, outcome, winner: n | null, by, best, verdicts: total })`. `status` result keeps `verdicts` (picks as `{ a, b, winner: n | null, outcome, by, reason, at }`) and prints
  `verdict: #1 vs #2 → tie · owner — reason`. Shared history (018) prints `#1 vs #2 → tie (owner)`; reasons stay in `review.md`.
- MCP: `winner: z.union([iter, z.enum(["tie","neither","later"])])`, `by: z.enum(["owner","agent"]).default("agent")`, `reason` optional, `no_reason: z.boolean().optional()`.
  The description says: use `by: "owner"` only to report a choice the user made in their own words.
- Docs: a disagreement between the two packs is recorded with `--winner tie`; `--by owner` only when the user stated the choice, with their words as the reason.
- ADR 0013 (about 40 lines): the creative record is local, append-only and in the owner's exact words; `by: owner` means an agent reported it, not proof;
  no lesson is inferred here; reviews (019) and decisions stay separate; old state is read, not migrated.

## Steps

1. `tests/decisions.test.ts`: `"a tie, a rejection and a deferral leave the best alone"`; `"a winner that earns it becomes best"`; `"a reason is required or marked as not given"`;
   `"an agent's pick is never recorded as the owner's"` (default is agent; `--by someone` → exit 2); `"decisions made before the log are still read"` (state with an old verdict and an empty reason);
   `"twenty at once are all kept"` (20 parallel processes, ids unique); `"a damaged line is reported, not fatal"` (truncated last line, then an append → the new one reads back);
   `"a refused verdict writes nothing"`; `"the log is ignored by Git"`.
2. Implement, wire status and report, MCP, docs, ADR. `pnpm verify`; MCP suite (add a tie call there).
   Commit: `Verdict: ties, rejections and who decided, in an append-only log`.

## Review focus

`--winner 2` still works as a string; `--winner 3` when comparing 1 and 2 is refused; multi-line reasons stay on one JSON line; newline characters U+2028 inside words; reports from 018 show no reason.

## STOP conditions

- Anything outside the listed readers uses `state.verdicts`.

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
