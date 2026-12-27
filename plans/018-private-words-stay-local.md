# Plan 018: Private words stay out of the shared report

> **Executor instructions**: Read the whole plan first. Work test-first: write the named tests, watch
> them fail for the stated reason, then implement. Run each verification and confirm the result
> before moving on. If a STOP condition occurs, stop and report. The reviewer maintains
> `plans/README.md`; do not edit it.
>
> **Drift check**: open every file named under "Current state". If the code no longer matches the
> description, and an earlier plan in this stack does not explain it, that is a STOP condition.

## Status

- **Priority**: P1 · **Effort**: S · **Risk**: LOW
- **Depends on**: none
- **Planned at**: commit `7ab02a1` + earlier plans in this stack, 2026-12-25

## Why this matters

`.gitignore` (here and in `templates/init/gitignore`) ignores `projects/*/.continuity/*` but re-includes
`report.md`. `ct report` copies review notes, the full critique, verdict reasons, release justifications
and the direction's reason into that file, so private client feedback is one `git add` from being
published. After this plan the report is built only from fields on an explicit list, and the private
words go to a file Git ignores.

## Current state

- `src/cli/commands/report.ts`: one function builds `lines` and writes `.continuity/report.md`. Private text enters at:
  `d.reason` (direction), `it.release.justification`, `it.note`, `critique.md`, and `v.reason` in "History".
- `src/cli/lib/store.ts`: `IterationRecord`, `ProjectState`, `iterationDir`, `readState`.
- `emitResult({ file, iteration, markdown })`: the MCP `report` tool returns `markdown` (see `src/mcp/tools.ts`).

## Scope

Modify `src/cli/commands/report.ts`; create `src/cli/lib/report.ts`, `tests/report.test.ts`; one line each in
`plugin/commands/render.md`, `CLAUDE.md`, `templates/init/CLAUDE.md` if they describe the report's content.
Out of scope: `store.ts`, the committed `projects/example-*/.continuity/report.md` files, both gitignore files.

## Design

`src/cli/lib/report.ts` exports two pure functions:

```ts
/** Everything the shared report may say. A field not named here cannot reach it. */
export interface SharedFacts { title: string; logline?: string; /* …explicit fields only… */ }
export function sharedReport(facts: SharedFacts): string;
export interface PrivateWords {
  slug: string; iteration: number; note?: string; critique?: string; justification?: string;
  directionReason?: string; verdicts: { label: string; reason: string }[];
}
export function privateReview(words: PrivateWords): string;
```

- `SharedFacts` holds primitives and narrow objects, never an `IterationRecord`, `ProjectState` or `Direction`
  whole. The command picks each field by name, so a new private field on a record stays private by default.
- The shared report keeps every current non-private line: direction profile and hook → action → payoff,
  claims with kind and source (already committed in `direction.json`), product evidence, format table, gate,
  scores, playback, audio, render, known issues, contact sheet, and history as `#1 vs #2 → **#2**` with no reason.
- A release with a justification says `documented exceptions` in place of the text; without one, `no exceptions`.
- When private text exists, the shared report ends with
  `Review notes are kept locally in .continuity/review.md and are not shared.`
- The command writes `privateReview()` to `.continuity/review.md` every time, even when it is empty of words
  (then it says `No private notes on this iteration.`), so it never shows an older iteration's notes.
- `emitResult({ file, privateFile, iteration, markdown })`; `markdown` is the shared text only.

## Steps

1. Write `tests/report.test.ts`.
   - `"no private word reaches the shared report"`: in a temp git workspace with a buildable one-scene project
     (use `templates/project` files), seed `state.json` through the store with a unique marker in the note, a
     verdict reason, the release justification and an unknown extra field on the iteration
     (`secretLater: "ZZ-FUTURE"`), a marker in `critique.md`, and one in `direction.json`'s `reason`. Copy
     `templates/init/gitignore` in, with its `{{…}}` placeholders filled as `src/cli/commands/init.ts` does. Run `ct report`.
     For every file listed by `git add -An`, except the project's own `direction.json`, assert that no marker appears.
     Also assert none appears in the command's result `markdown` (read it through `CT_RESULT_FILE`, see `src/cli/lib/result.ts`).
   - `"the private words are still readable locally"`: every known marker is in `.continuity/review.md`, and
     `git check-ignore` confirms that file is ignored.
   - `"facts stay in the shared report"`: scores, gate, history winner and the scene table are present.
   - `"a new iteration does not show the last one's notes"`.
   Run: the first test fails because the note is in `report.md`.
2. Implement the two functions and rewire the command. All pass.
3. Update the doc lines. `pnpm verify` exits 0. Commit: `Report: private words stay in a local file`.

## Review focus

Newlines or Markdown in a note; `emitResult` leaking what the file does not; a stale `review.md`;
findings text (from the engine) is not private and must still appear.

## STOP conditions

- A private field turns out to be needed by a caller that reads `report.md`.
- The fixture cannot be made to build without a browser.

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
