# Plan 020: The critic's full critique is saved

> **Executor instructions**: Read the whole plan first. Work test-first: write the named tests, watch
> them fail for the stated reason, then implement. Run each verification and confirm the result
> before moving on. If a STOP condition occurs, stop and report. The reviewer maintains
> `plans/README.md`; do not edit it.
>
> **Drift check**: open every file named under "Current state". If the code no longer matches the
> description, and an earlier plan in this stack does not explain it, that is a STOP condition.

## Status

- **Priority**: P1 · **Effort**: S · **Risk**: LOW
- **Depends on**: 019
- **Planned at**: commit `7ab02a1` + earlier plans in this stack, 2026-12-25

## Why this matters

`ct score` accepts a full critique, but `plugin/agents/critic.md` step 7 tells the critic to send only
`--note "<one-line summary>"`, and the critic has no Write tool to make a file for `--file`. The reasoning is lost
when the chat ends. After this plan the critic pipes its whole critique in, and a missing or thin one is visible.

## Current state

- `src/cli/commands/iterate.ts` `score` (as changed by 019): `--file <path>` or `--critique "<markdown>"`.
- `plugin/agents/critic.md` steps 6–7; `plugin/skills/critique/SKILL.md` "Output format (write to the iteration as critique.md, and report)";
  `plugin/commands/make-video.md` steps 5–7; `plugin/commands/review.md`; `plugin/commands/iterate.md` step 5; `src/mcp/prompts.ts` `reviewPrompt` step 7
  (already asks for the full markdown) and the make-video prompt step 6; `src/mcp/tools.ts` `score` description.

## Scope

`src/cli/commands/iterate.ts` (`score`), `src/cli/lib/reviews.ts`, `src/cli/commands/status.ts`, `src/cli/lib/report.ts`,
`src/mcp/tools.ts` (`score`), `src/mcp/prompts.ts`, the `plugin/` files above, `tests/reviews.test.ts`. Not `verdict`, not the rubric table.

## Design

- `--file -` reads the critique from stdin (`readFileSync(0, "utf8")`), so quotes, backticks and `$` survive. Blank stdin → `UsageError`.
- `export function critiqueGaps(markdown: string | undefined): string[]` in `reviews.ts` returns, in this order, any of:
  `"no critique"` (undefined or blank; then nothing else), `"no timecodes"` (nothing matching `/\b\d{1,2}:\d{2}(\.\d+)?\b|@\s*\d+(\.\d+)?s\b/`),
  `"no strongest moment"` (no line starting, after optional `#`, `*` or `-` marks, with `Strongest`, any case),
  `"nothing to keep"` (no such line starting with `Keep`). Gaps warn and never fail the score.
- `score` warns `critique is incomplete: <gaps joined with ", ">` and emits `critiqueGaps`. `status` prints `critique missing` on a review line
  with none and includes `critiqueGaps` per review. `privateReview` (018) says `No critique was saved with this review.` when scores exist without one.
- The critique format in the skill gains, before "Top fixes":
  `Strongest moment: <element or join> @<time> — <what it does and why it works>`. Its heading becomes `## Output format (save it with ct score, and report)`.
- `critic.md` step 7 becomes a quoted heredoc with the full critique:

````
npx ct score <slug> --intent N … --playback <…> --note "<one line>" --file - <<'CRITIQUE'
<the whole critique, in the critique skill's format>
CRITIQUE
````

  and says: if the result lists `critiqueGaps`, complete the critique and score again.
- `make-video.md` and `iterate.md`: after the critic returns, `npx ct status <slug>` must show the review with its critique; if missing, ask the critic
  to save it before fixing anything. `review.md`: say the full critique is saved with the scores.
- MCP `score` description says what the critique must contain; it stays optional.

## Steps

1. Tests in `tests/reviews.test.ts`: `"a critique piped in is stored exactly"` (body with backticks, `$HOME`, both quote marks and an em dash);
   `"blank stdin is refused and changes nothing"`; `"gaps name what a thin critique lacks"` (table of inputs → arrays, including a full sample → `[]`);
   `"status says when a critique is missing"`; `"the critic is told to save the whole critique"` (reads `plugin/agents/critic.md` and asserts `--file -` and the heredoc).
2. Implement, then the docs. `pnpm verify`; MCP suite. Commit: `Critic: the whole critique is saved, and a missing one is visible`.

## Review focus

Waiting forever on a terminal with no piped input (when `process.stdin.isTTY`, `UsageError` instead); MCP children have stdin ignored and must not be affected;
Windows line endings kept as sent.

## STOP conditions

- `hooks.test.ts` or `package.test.ts` pins text you must change in a way that conflicts with this plan.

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
