# Plan 022: Your feedback is kept word for word

> **Executor instructions**: Read the whole plan first. Work test-first: write the named tests, watch
> them fail for the stated reason, then implement. Run each verification and confirm the result
> before moving on. If a STOP condition occurs, stop and report. The reviewer maintains
> `plans/README.md`; do not edit it.
>
> **Drift check**: open every file named under "Current state". If the code no longer matches the
> description, and an earlier plan in this stack does not explain it, that is a STOP condition.

## Status

- **Priority**: P1 · **Effort**: S · **Risk**: LOW
- **Depends on**: 021 and 024 (shared files)
- **Planned at**: commit `7ab02a1` + earlier plans in this stack, 2026-12-25

## Why this matters

When the owner says "The opening is beautiful. Keep it.", an agent acts on it and the words are gone with the chat. After this plan
explicit feedback is saved first, exactly as said, against the cut it was about.

## Current state

- `src/cli/lib/decisions.ts` (021): append-only `.continuity/decisions.jsonl`, `appendDecision`, `readDecisions`.
- `score --file -` (020) shows how stdin is read, including the TTY guard.
- `plugin/commands/iterate.md`: the user's notes arrive in `$ARGUMENTS` and are applied in step 2, never recorded.
- `src/cli/commands/index.ts` lists commands in help order; `src/mcp/prompts.ts:14` lists tools; `tests/mcp.test.ts` checks tool names.

## Scope

Create `src/cli/commands/feedback.ts`, `tests/feedback.test.ts`; modify `decisions.ts`, `commands/index.ts`, `status.ts`, `report.ts` (command and lib, private file only),
`src/mcp/tools.ts`, `src/mcp/prompts.ts`, `tests/mcp.test.ts`, `plugin/commands/iterate.md`, `plugin/skills/continuity/SKILL.md`, the command lists in `CLAUDE.md` and `README.md`.

## Design

```ts
export interface Feedback {
  id: string; at: string; kind: "feedback"; by: "owner"; words: string;
  scene?: string; time?: number;       // seconds in the film, as the owner gave them
  cut?: Cut;                            // the iteration whose sources are current, when there is one
}
export type Decision = Pick | Feedback;
```

- `ct feedback <project> (--words "…" | --file <path|->) [--scene id] [--at seconds]`. With neither, it lists saved feedback, oldest first. Both → `UsageError`; blank → `UsageError`.
- Exact text: no trimming, no newline conversion. The one exception is a single final newline from `--file`, which a heredoc adds; remove exactly one.
- `--scene` must exist in `storyboard.json` (read the raw JSON; if it cannot be read, say so) and unknown ids suggest the nearest (`src/spec/nearest.ts`). `--at` is ≥ 0.
- The cut comes from `iterationForHash`; `feedback` never creates an iteration. Its `digest` is that iteration's `render?.digest`.
- Result: `{ id, words, scene, time, iteration: n | null, total }`, or `{ feedback: [...] }` when listing. `status` result gains `feedback` and prints the last five, dim, first line only, cut at 100 characters.
- `privateReview` lists feedback in full. The shared report shows none of it, not even a count.
- MCP tool `feedback` `{ slug, words?, scene?, at? }`, passing words with `--words=`; `words` is `z.string().min(1).max(20_000)`.
- `iterate.md` gains a new first step: if the user gave notes, save them before touching anything, with a quoted heredoc (`npx ct feedback <slug> --file - <<'WORDS'`), one call per separate point only when the
  user separated them. Copy their words; never paraphrase, merge or correct. Notes an agent wrote are not feedback.
- `continuity` skill: a short section with the same rule for feedback given in conversation, plus: store only what they said about the film, nothing else from the chat.

## Steps

1. `tests/feedback.test.ts`: `"the words come back exactly"` (quotes, backticks, `$`, emoji, blank lines, leading spaces, CRLF); `"a heredoc's last newline is the only thing removed"`;
   `"feedback is tied to the cut on screen"` and `"…and to none when the sources changed"` (iteration count unchanged); `"an unknown scene is refused, with a suggestion"`;
   `"picks and feedback share one log and one id sequence"`; `"feedback never reaches the shared report"`; `"iterate saves the notes before applying them"` (order of steps in `iterate.md`).
2. Implement, wire, document. `pnpm verify`; MCP suite with one round trip. Commit: `Feedback: kept word for word, before anything changes`.

## Review focus

Words starting with `--` (MCP uses `--words=`; the CLI's `--words` form needs `=` there); very long text on a command line; old readers seeing the new kind.

## STOP conditions

- `readDecisions` callers from 021 cannot tell picks from feedback without a cast.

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
