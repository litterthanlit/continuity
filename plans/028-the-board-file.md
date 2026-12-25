# Plan 028: A board file says where everything sits, and one function reads it

> **Executor instructions**: Read the whole plan first. Work test-first: write the named tests, watch
> them fail for the stated reason, then implement. Run each verification and confirm the result
> before moving on. If a STOP condition occurs, stop and report. The reviewer maintains
> `plans/README.md`; do not edit it.
>
> **Drift check**: open every file named under "Current state". If the code no longer matches the
> description, and plans 018–024 do not explain it, that is a STOP condition.

## Status

- **Priority**: P1 · **Effort**: M · **Risk**: MED (it changes what the source hash covers)
- **Depends on**: 018–022 merged into `claude/studio`
- **Planned at**: commit `fbe1d97`, 2026-12-25

## Why this matters

`storyboard.json` holds order, length, beats and copy, but at most one coarse grid cell per element. It
cannot say where something starts and where it ends, so no storyboard can be drawn before scenes exist.
This plan adds `projects/<slug>/board/board.json` and one function that turns it, plus the storyboard, into
exact frames. The file is separate because any edit to `storyboard.json` changes the source hash and drops a
finished film's check. Planning must not do that. In return, nothing in `board/` may ever reach a film.

Drawing the board is plan 029. This plan has no browser and no new command.

## Current state

- `src/build/hash.ts`: `SKIP` (`.continuity`, `node_modules`, `.DS_Store`) applies at **every** depth. `sourceEntries(dir)` lists the
  hashed top-level names; `store.ts` uses it for snapshots and `ct restore`. `sourceHash` hashes `hashedFiles(dir)`.
- `src/build/build.ts`: `loadStoryboard(slug, srcDir)` parses the storyboard and analyses its music. `buildProject` imports
  `scenes/<id>.tsx` and `theme.ts`, copies `assets/`, then copies `music.src` from **any** project path. So today a scene can import
  `../board/x.json`, and `"music": { "src": "board/x.wav" }` plays.
- `src/spec/storyboard.ts`: `strict()` (private) builds objects that name unknown keys and suggest the nearest. `MusicSchema.src` is a
  regex. `parseStoryboard(raw, { grid })` resolves beats and bars to seconds. `sceneTimings(sb)` gives each scene's global `start` and
  `overlapNext`.
- `src/spec/campaign.ts`: `campaignPlans(board, manifest)` returns `{ seconds, aspect, storyboard, sound }` per cut and shape.
  `storyboard` is the **raw** one, which `prepareVariant` writes to disk. It overwrites `format.aspect`, and calls `parseStoryboard` without a
  grid, so a cut that has its own music and is timed in beats always throws. Its only caller in `src/` is `src/cli/commands/campaign.ts`.
- `src/cli/commands/mix.ts` `cueSheet`: every cue's `src` must already start with `assets/`. But `--sheet`, and a cut's `sound` in `campaign.ts` (`soundSheet`), take any
  JSON file in the project.
- `src/cli/lib/campaign.ts` `fingerprint(root)` skips only `.continuity`; a variant whose fingerprint changed is never regenerated.
- `src/cli/commands/lint.ts`: `--storyboard` reports `lintStoryboard` findings and emits scene timings. MCP `lint` calls it.
- `src/cli/commands/gate-status.ts` `projectOf`: which changed paths make a project "dirty" for the Stop hook.
- `plugin/hooks/post-edit.mjs`: a regex picks the files whose edits run `ct lint <slug> --fast`.
- `src/mcp/files.ts` `ALLOWED`: the files MCP clients may read and write, repeated in the error message.
- `src/lint/source.ts`: `lintSources` walks every project folder except `assets`, in both `ct lint` and `ct check`. `stripComments` (private) is the pattern to reuse.

## Scope

Create `src/spec/board.ts`, `src/cli/lib/board.ts`, `tests/board.test.ts`, `tests/fixtures/ledgerly/` (below),
`docs/decisions/0014-board-folder.md`.
Modify `src/build/hash.ts`, `src/build/build.ts` (one guard call), `src/lint/source.ts` (the guard, export it), `src/spec/storyboard.ts` (export
`strict`; `MusicSchema.src`), `src/spec/campaign.ts`, `src/cli/lib/campaign.ts`, `src/cli/commands/campaign.ts` (use the loader),
`src/cli/commands/lint.ts`, `src/cli/commands/mix.ts` (`--sheet` only), `src/cli/commands/gate-status.ts`, `plugin/hooks/post-edit.mjs`, `src/mcp/files.ts`, the
descriptions of `lint`, `read_project_file` and `write_project_file` in `src/mcp/tools.ts`, `plugin/skills/continuity/reference/api.md`, and tests: `campaign`, `hooks`, `mcp`, `source-lint`, `store`.

Out of scope: `ct check` and `store.ts` behaviour, `prepareVariant`'s copy list (it must keep leaving `board/` out), any drawing, any approval.
These keys come with the plan that uses them, so refuse them for now: `references` (030), `style` (031), `from` (033).

## Design

### The file

```jsonc
{ "version": 1,
  "draw": { "decision.track": "track.svg" },          // "scene.element" → a file in board/art/
  "panels": [{
    "id": "move-the-date", "scene": "decision",       // panel ids are unique in the file, same rule as scene ids
    "focus": "runway",
    "frames": [                                        // the film's own shape, 1 to 4
      { "at": "start", "place": { "runway": { "box": [8,22,62,24], "text": "before" }, "track": [8,72,84,8] } },
      { "at": "settle", "place": { "runway": { "box": [8,22,62,24], "text": "after" } } } ],
    "layouts": { "9:16": [ /* frames */ ], "15s 9:16": [ /* frames */ ] },
    "camera": { "move": "hold", "to": "runway", "why": "…" },   // to and why optional
    "sound": [{ "at": "settle", "cue": "one soft click" }],
    "question": "Can you tell what changed the number?" }] }
```

- Every object uses `strict()`. `version` is `z.literal(1)`; a larger number says `made by a newer Continuity; update to read it`.
- `at`: `"start"`, `"end"`, a beat id, or seconds into the scene. A beat named `start` or `end` is an error when a panel uses that word.
- `box`: `[x, y, w, h]` in percent of the frame, finite; `w` and `h` above 0. It may run past the frame.
- `place` values: a box, `{ box, text? }`, or `null` (gone). `text` names a key in the scene's `text`; without it the element's own id is used
  if that key exists. The copy itself never appears in `board.json`.
- A frame may instead have `"sketch": "file.png"` (from `board/art/`: svg, png, jpg, webp), with `place` optional.
- `camera.move`: `hold | push | pull | pan | tilt | orbit | handheld`.
- `frames` may be missing only if `layouts` has an entry. Layout keys: a shape, or `"<seconds>s <shape>"`. The film's own shape alone is
  an error (`put these in "frames"`).

### Reading it: `src/spec/board.ts` (pure; no file system, no browser)

```ts
export type Box = [number, number, number, number];
export interface Placed { box: Box; role?: ElementRole; key?: string; copy?: string; draw?: string }
export interface Pose { at: string | number; frame: number; time: number; items: Record<string, Placed>; sketch?: string }
export type PanelStatus = "drawn" | "needs framing" | "rough" | "empty";
export interface ResolvedPanel {
  id: string; scene: string; shot: number; status: PanelStatus;
  from: number; to: number;                  // first and last film frame, inclusive
  poses: Pose[]; rev: string | null;         // the picture's code; null unless "drawn"
  focus?: string; camera?: BoardPanel["camera"]; sound: { at: string | number; frame: number; cue: string }[]; question?: string;
}
export interface ResolvedBoard { seconds?: number; aspect: Aspect; fps: number; frames: number; panels: ResolvedPanel[]; issues: string[] }
export function parseBoard(raw: unknown): { ok: true; value: BoardFile } | { ok: false; issues: string[] };
/** `sb` is already resolved for one cut and shape. `master` is the shape in storyboard.json, never the cut's. `art` gives a file's content digest. */
export function resolveBoard(sb: Storyboard, board: BoardFile | undefined, o: { master: Aspect; art: (file: string) => string | undefined }): ResolvedBoard;
```

- The cut is `sb.format.campaign?.seconds`. Frames for a panel: `layouts["15s 9:16"]`, else `layouts["9:16"]`, else `frames` only when
  `aspect === master`, else status `needs framing` with no poses. Never crop or fall back to another shape.
- Moments: `start` = the incoming overlap; `end` = one frame before `duration - overlapNext`; a beat = its resolved time. `frame` =
  `Math.round((sceneStart + local) * fps)` except `end`, which is `Math.round((sceneStart + duration - overlapNext) * fps) - 1`; `time` = `frame / fps`.
- Within one panel an element left out of `place` stays where it was; `null` removes it. Nothing carries from panel to panel.
- Panels are listed in film order, then file order inside a scene. The first panel of a scene starts at the scene's first frame; each later one at
  its own first moment; each ends one frame before the next panel of that scene, the last at the scene's last frame. Overlapping scenes
  therefore have overlapping ranges.
- Order. Inside a panel, pose frames strictly increase. Inside a scene, each panel's first frame is later than the previous panel's first frame. A panel's last pose may
  fall on or after the next panel's first frame (it shows where the move is going). A pose frame past the scene's last frame is an error, also when rounding put it there.
  A panel with no frames for this shape takes its first moment from `frames`, else from its first layout.
- A scene with no panel still gets one, with the scene's id: `rough` when any element has an `anchor` (one pose at half the scene; each anchored
  element's box is its cells on the 6×6 grid), else `empty`. If a panel elsewhere already uses that id, name it `<scene>-shot`.
- A panel whose scene is not in this cut is left out silently. A scene in neither the storyboard nor the campaign is an error (`src/cli/lib/board.ts`).
- `rev`: the first 8 hex digits of SHA-256 over JSON with sorted keys of `{ aspect, focus, camera: { move, to }, poses: [{ at, items, sketch }] }`,
  where `items` carry box, role, key, copy and the drawing's name **and digest**. Not included: times, `why`, `sound`, `question`, theme.
- `issues` are sentences that start with the panel: `panel "five-more": forecast has no beat "clse" (did you mean "close"?)`. For a cut, add it:
  `panel "five-more" (15s cut): …`, never the shape, so four shapes report it once. Report: an unknown beat, element, text key, `focus` or `camera.to`
  (with `nearest`); a moment outside the scene; any break of the order rule; a missing drawing. A `draw` key whose scene is not in this cut is ignored here;
  `loadBoard` checks those keys once. An element is known when it is in the scene's `elements` or its `text`.

### Loading: `src/cli/lib/board.ts`

```ts
export interface BoardView { seconds?: number; aspect: Aspect; storyboard: Storyboard; music?: Music; board: ResolvedBoard }
export async function loadBoard(slug: string): Promise<{ file?: BoardFile; views: BoardView[]; findings: Finding[] }>;
```

- `views[0]` is the film; then each campaign cut and shape. Works with no `board/` folder (`file` undefined).
- If the storyboard does not load for any other reason: `views: []` and `loadStoryboard`'s findings, unchanged. `ct lint --storyboard` takes the storyboard and its findings from here, so nothing
  is reported twice.
- Checked once for the whole file: every `panels[].scene` and `draw` key against the storyboard plus `extraScenes`; every layout key's cut length against `campaign.json`
  (`"20s 9:16"` with no 20 s cut is an error that lists the cuts). Every shape alone in `layouts` is also resolved with the film's own timing, for its issues only: a project
  with no campaign must still hear about a mistake in its `9:16` layout.
- A sound file that does not exist yet is normal while planning, and never stops a board that does not count its beats. When the film's own `music.src` is missing, keep today's
  `music` finding (lint still fails on it, once) but build the view from `parseStoryboard(raw)` without a grid. If that fails because something counts beats, `views: []`.
- Findings: `source: "schema"`, `rule: "board"`, `severity: "error"`, without duplicates. `needs framing` is one `info` per panel and cut or shape. An invalid
  `campaign.json` is an error here only when a board file exists.
- Drawings: read with `lstat`; only regular files directly in `board/art/`, name `^[a-z0-9][a-z0-9_.-]*$`. A symlinked `board`, `art` or file is an error.

### Campaign cuts

- `campaignPlans(board, manifest, grids?: ReadonlyMap<number, MusicGrid>)`: pass each cut's grid to `parseStoryboard`, and also return
  `resolved: parsed.value`. `storyboard` stays exactly as it is.
- `src/cli/lib/campaign.ts` gains `loadCampaign(slug, dir = projectDir(slug)): Promise<(Plan & { music?: Music })[]>`: reads both files, calls `loadMusic` for each cut
  whose music file exists, then `campaignPlans`. For a missing file leave out the grid and `music`; do not throw. `ct campaign` uses it, so a cut with missing audio still fails
  alone, with today's `Missing campaign sound input: …`, and the other cuts still run. A cut that counts beats and has no file yet does fail the whole campaign, as today.

### Keeping planning and film apart (all in one commit)

1. `hash.ts`: leave out the **top-level** folder named `board`, in `sourceEntries` and `sourceHash`. `assets/board.json` and `lib/board/x.ts` still count.
2. One helper, `inBoard(path)`: `posix.normalize(path).toLowerCase()` is `board` or starts with `board/`. `MusicSchema.src`, the campaign's `sound` and `ct mix --sheet` refuse such a path:
   `… cannot come from board/; put it in assets/` (for a sheet: `keep it beside storyboard.json`).
3. `boardRefs(projectDir): Finding[]` in `src/lint/source.ts`, called by `buildProject` before it imports anything (`source: "build"`, `rule: "board-in-film"`,
   error, with file and line). Scan `.ts .tsx .js .jsx .mjs` outside `board/`, `assets/`, `node_modules` and `.continuity`, comments stripped. A string literal is a hit
   when it contains a slash and resolves into `<project>/board/`, either from its own file's folder or from the project root; compare in lower case.
   A template literal that has `/board/` or `board/` right after a `${…}` is a hit too. `../lib/board/x` and "the board/room" are not.
   Say in the ADR that a path put together at run time is not caught.
4. `gate-status.ts` `projectOf`: a path under `board/` does not make a project dirty.
5. `lintSources` skips the top-level `board/`, or a script left there would fail a check that no longer covers it. `fingerprint` skips it too, or planning would block a
   campaign variant from being regenerated. Only the top level, in both.
6. Board problems never enter `ct check` or plain `ct lint`.

### What people see

- `ct lint <slug> --storyboard` adds the board findings. When a board file exists it prints one line per panel of the film
  (`move-the-date   frames 0–149   drawn`), then one line per campaign view (`15s 9:16 · 2 of 4 drawn`). It adds `emitResult({ board: { views: [{ seconds, aspect, frames, panels: [{ id, scene, status, from, to, rev }] }] } })`.
- `post-edit.mjs`: an edit to `board/board.json` runs `ct lint <slug> --storyboard`. Other files keep today's command.
- MCP files: add `board/board.json` and `board/art/<name>.svg`, and name both in the error message.
- `api.md`: one section with the example above and the rules an author needs. The ADR: why a separate folder, what the hash leaves out, the guard and its limit.

## Fixture

`tests/fixtures/ledgerly/` (no `scenes/` folder): `storyboard.json`, `board/board.json`, and four small SVGs in `board/art/` (`track`, `handle`, `old`, `new`; a line, a circle, two curves).

- 16:9, 30 fps, `litt-light`, three scenes with hard cuts: `decision` 5 s (beats `grab` 1.2, `settle` 3.2), `forecast` 5 s (`extend` 1, `close` 3.4), `close` 4 s (`land` 0.6).
- Text: `decision` label "Runway", before "14 months", after "19 months", ask "Hire two engineers", jan "January", jun "June"; `forecast` title "Five more months",
  m14 "14", m19 "19"; `close` name "Ledgerly", line "See the runway before you hire.", cta "Try it free".
- Elements: `decision` label (label), runway (stat), ask (body), track (ui), handle (ui), month (caption); `forecast` title (headline), old (ui), new (ui), m14 (caption),
  m19 (stat); `close` name (headline), line (body), cta (cta).
- Panel `move-the-date` (decision, focus runway, camera hold). `start`: label [8,16,30,5], runway [8,22,62,24] text before, ask [8,62,36,6], track [8,72,84,8],
  handle [8.7,71.6,5,8.9], month [8,83,14,4.5] text jan. `settle`: runway text after, handle [56.7,71.6,5,8.9], month [56.9,83,14,4.5] text jun.
  Its `9:16` layout, `start`: label [8,18,60,2.6], runway [8,21,84,11] before, ask [8,50,70,3.4], track [8,56,78,4.5], handle [8.4,55.8,8.9,5], month [8,62,30,2.6] jan.
  `settle`: runway after, handle [53,55.8,8.9,5], month [53.4,62,30,2.6] jun.
- Panel `five-more` (forecast, focus new, camera push to new). `start`: title [8,12,60,11], old [8,34,84,48], m14 [66,83.5,8,5]. `close`: title null,
  old [-62,14,156,70], new [-62,14,156,70], m14 [45.2,86,10,6.5], m19 [81.2,86,10,6.5].
- Panel `name` (close). `land`: name [8,30,56,20], line [8,54,62,8], cta [8,70,20,9].

## Steps

1. `tests/board.test.ts`, reading the fixture:
   - `"a film with no scenes has exact frames"`: 420 frames; ranges 0–149, 150–299, 300–419; pose frames 0, 96, 150, 252, 318; no issues.
   - `"a crossfade overlaps its shots"`: two 3 s scenes, 0.5 s crossfade → 165 frames, ranges 0–89 and 75–164; `end` of the first is frame 74, `start` of the second 90.
   - `"what a frame leaves out stays, null removes it"`; `"the next panel starts from nothing"`.
   - `"two panels split a shot"`: a second `decision` panel starting at `settle` → 0–95 and 96–149.
   - `"another shape is never guessed"`: 9:16 with master 16:9 → drawn, needs framing, needs framing. `"a cut's own layout wins"`: `15s 9:16` over `9:16`.
   - `"the code follows the picture"`: button box, headline copy, camera move, drawing bytes → only that panel's `rev` changes; `question`, `why`, a sound cue, scene length and
     a moved beat → none; putting a value back restores the old code.
   - `"panels in one shot keep their order"`: the second starting earlier, or together with the first, is reported; `4.99` in a 5 s scene is reported (it would land on frame 150).
   - `"mistakes name the panel and the nearest word"`: a table over every issue listed above, plus an unknown key, `version: 2`, a duplicate id, `frames` for the film's own shape in `layouts`.
   - `"a moment past a shortened shot is refused"`: `at: 4.5` in a scene cut to 3.3 s.
   - `"an older storyboard still reads"`: `projects/example-launch` (seven `rough` panels), `tempo` (two `empty`, then `rough`) and `kora` (all `empty`) without a board → no findings.
   Implement `board.ts`. Commit: `Board: one file for where things sit, one function that reads it`.
2. `tests/campaign.test.ts`: `"a cut timed to its own music resolves"` (fails today: "the storyboard has no music"; use a fake grid, 120 bpm, 4 s for 8 beats), and `storyboard` stays raw.
   Implement, then `loadCampaign`. Test `loadBoard` on a temp copy of Tempo: 13 views; a panel on a campaign-only scene; a beat missing from the 15 s cut is reported once and names it;
   `draw["set.dial"]` is fine although the 6 s cut has no `set`; `"20s 9:16"` is refused; a mistake in the fixture's `9:16` layout is reported with no campaign; with `mix-15s.wav` removed all
   13 views still load and `ct campaign --seconds 6` still prepares its cut; with the film's own `mix.wav` removed it also has 13 views and one `music` finding; a broken `storyboard.json` gives `views: []` and one finding.
   Commit: `Campaign: a cut can be timed to its own music`.
3. Separation, on a temp project with a recorded passing check (`recordCheck`, as in `tests/store.test.ts`):
   - `"editing or breaking the board leaves the check valid"`: write, edit, then write invalid JSON → same `sourceHash`, `gate.ok` still true. `"a file named board elsewhere still counts"`.
   - `"restore leaves the board alone"`; `"a script in board/ is not linted"` (`Math.random()` in `board/notes.ts`, plain lint clean); `"a board in a campaign variant does not block it"`.
   - `"nothing in board/ can reach a film"`: static import, `await import`, `export … from`, `new URL(…, import.meta.url)`, `` `${root}/board/x` ``, `theme.ts`, a `lib/` file, music as `board/x.wav`,
     `./board/x.wav`, `././board/x.wav`, `.//board/x.wav` and `Board/x.wav`, a cut's `sound: "board/cues.json"`, `ct mix --sheet board/cues.json` → each an error that names the file. The two near misses pass. Every project in `projects/` has no hit.
   - `tests/hooks.test.ts`: a board-only edit does not block Stop; the edit hook reports a misspelled beat in `board.json`.
   Commit: `Board: planning never reopens a film, and never enters one`.
4. CLI, MCP files, docs. MCP test: write a broken `board/board.json`, `lint` with `storyboardOnly` returns the finding; `board/art/x.png` and `board/../x` are refused.
   Commit: `Lint --storyboard: reads the board too`.
5. `pnpm verify` and the MCP suite.

## Review focus

`sourceHash` for a project without `board/` must equal today's project part. A symlinked `board`. A panel id equal to another scene's id. Two aspects of one cut reporting the same
issue twice. Layout frames with other moments than `frames`. Beats off the frame grid (24 fps).

## STOP conditions

- The source hash must cover `board/` for something in the engine to work.
- `campaignPlans` cannot return `resolved` without changing what `prepareVariant` writes.
- Any existing test needs a changed expectation, apart from lists of file names.

## Maintenance notes

- `src/build` is part of the engine hash, so this change asks every project for one new `ct check`. Say so in the PR.
- 029 draws `ResolvedBoard`; 032 plays it; 033 approves `rev`; 034 measures finished scenes against `Placed.box`. Nobody else should parse `board.json`.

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
