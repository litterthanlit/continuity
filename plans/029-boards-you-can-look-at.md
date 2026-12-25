# Plan 029: `ct board` draws the storyboard before any scene is built

> **Executor instructions**: Read the whole plan first. Work test-first: write the named tests, watch
> them fail for the stated reason, then implement. Run each verification and confirm the result
> before moving on. If a STOP condition occurs, stop and report. The reviewer maintains
> `plans/README.md`; do not edit it.
>
> **Drift check**: open every file named under "Current state". If the code no longer matches the
> description, and plan 028 does not explain it, that is a STOP condition.

## Status

- **Priority**: P1 · **Effort**: M · **Risk**: MED (a placeholder must never reach a finished film)
- **Depends on**: 028
- **Planned at**: commit `fbe1d97` + plan 028, 2026-12-25

## Why this matters

Changing a board takes minutes; changing a finished scene takes much longer. Today nothing can be seen until
scenes are written, because the build stops at the first missing scene. After this plan one command
draws every shot at its start and end, for any cut and shape, as an image an agent can read and a page a
person can open offline. A throwaway copy of the engine proved the approach: three drawn frames took about 4 s, and
a seven-scene film with one missing shot built without errors and gave a picture for each shot.

## Current state

- `src/spec/board.ts` (028): `resolveBoard` → `ResolvedBoard` with panels, poses, boxes in percent, film frames, `rev`.
  `src/cli/lib/board.ts` (028): `loadBoard(slug)` → `{ file, views, findings }`. Each view has its resolved `storyboard` and `music`.
  `finding.data.views` lists the cut and shape pairs affected by a resolution error.
- `src/build/build.ts` `buildProject(slug, opts)`: `opts.only` builds one scene and turns the others into placeholders; `transitionOf` then drops `pairs` and
  `layers`, since there is nothing to carry. A missing scene file is the error `scene-missing`. With `write`, it emits HTML even when `ok` is false.
- `src/cli/lib/frames.ts` `captureFrames(slug, times, outDir, prefix, compositionDir)` takes full-size PNGs. `src/cli/lib/times.ts` `keyTimes(build)` gives one settled
  moment per scene. `src/cli/lib/browser.ts` `screenshotHtml(html, out, { width, baseDir })`. `src/cli/lib/sheet.ts` embeds Geist Mono as a data URI (`monoFace`).
- `src/kit/core.tsx`: `Stage`, and `Safe`'s insets: title 5%; social `12% 14% 20% 8%`. `src/spec/campaign.ts` `campaignFrame(aspect)`: the safe area for cuts.
- `src/kit/*.tsx` start with the two `@jsxRuntime` / `@jsxImportSource preact` comments. Copy them.
- `src/cli/lib/store.ts` `currentIteration(slug)` creates an iteration. This command must never call it.
- Commands are listed in `src/cli/commands/index.ts`, `README.md` (CLI list and MCP table), `CLAUDE.md`, `src/mcp/prompts.ts`; tools in `src/mcp/tools.ts`
  (copy `contact_sheet`); `tests/mcp.test.ts` lists the tool names.

## Scope

Create `src/board/draw.tsx`, `src/cli/lib/board-page.ts`, `src/cli/commands/board.ts`, `tests/board-draw.test.ts`.
Modify `src/build/build.ts` (the `draft` option only), `src/cli/commands/index.ts`, `src/mcp/tools.ts`, `src/mcp/prompts.ts`, `src/mcp/resources.ts` (the command-to-tool map), `README.md`, `CLAUDE.md`,
`plugin/skills/continuity/SKILL.md` (one step between storyboard and style frames), `plugin/agents/director.md` (it may write `board/`),
`tests/browser.slow.test.ts`, `tests/mcp.test.ts`.

Out of scope: movement between frames and sound (032), approvals and going back to an older board (033), comparing with built scenes (034), the Stop hook (031), `src/build/hash.ts`.
`src/board/` must stay outside the engine hash list: changing how boards are drawn must not reopen films.

## Design

### The build option

```ts
/** Rough scenes held in memory, for boards. A scene in `scenes` is used in place of its file. */
draft?: { storyboard: Storyboard; music?: Music; scenes: ReadonlyMap<string, SceneDefinition> };
```

- Use a clone of `draft.storyboard` and `draft.music` in place of `loadStoryboard` (the build changes `theme`).
- `draft` without `outDir`, or with `outDir` equal to `buildDir(slug)`, throws `a draft needs its own output folder`.
- The result's `hash` is the word `"draft"`, so nothing can record it as evidence for the real sources.
- `transitionOf` drops `pairs` and `layers` as it does for `only`.
- A scene in neither `draft.scenes` nor `scenes/` is still `scene-missing`. The `board-in-film` guard still runs.
- Only `src/cli/commands/board.ts` calls `buildProject` with `draft:`. A test looks for such a call in every other file of `src/`; the word alone is common (`ct render --draft`).

### Drawing: `src/board/draw.tsx`

```ts
export const DRAW_VERSION = 1;
export function drawPose(pose: Pose, size: { width: number; height: number }, art: (file: string) => string /* data URI */): SceneDefinition;
export function fitText(copy: string, w: number, h: number): { size: number; lines: number };
```

- **One still scene per pose.** The board film has scenes `pose-1`, `pose-2`…, 1 s each, no transitions, no music, the view's theme and shape. Capture at
  0.5, 1.5, 2.5… This removes every timing risk: a frame at the end of a shot cannot show the next one.
- `<Stage bg="solid">` with each item at its box in pixels. Iterate `paintOrder(pose)` from 028 so the stacking order matches the revision.
- A drawing: `<img>` with a data URI, stretched to its box. It loads as a picture, so a script inside never runs. A sketch: the same, `object-fit: contain`, over the whole frame.
- Copy: Geist. Headline, title, stat, logo and no role: weight 500, `text-fg`. Label: 600, muted. Body and caption: 400, muted. `cta`: an accent pill, centred.
  `fitText` tries 1 to 4 lines and returns the largest `min(h / (lines * 1.08), (w * lines) / (length * 0.5))`.
- No drawing and no copy: a plain rounded box with a hairline border, and the element's id inside when it is at least 12% wide.
- Items are marked `data-layout-ignore`. Boards are not audited for layout.

### The command: `ct board <project> [--cut 15] [--aspect 9:16]`

1. `loadBoard`. No views: report the findings and exit 1, drawing nothing.
2. Choose the view. Neither flag: the film. `--cut`: that campaign cut, in the film's shape if the campaign has it, else its first shape; an unknown cut lists the known ones
   (`UsageError`). `--aspect` alone: the film's own timing in that shape (clone the storyboard, change `format.aspect`, `resolveBoard` again with the real master, and
   collect its `issues` with that view's identity as in 028).
   Report all findings. For each error, check `finding.data.views` for the selected pair of `seconds` (null for film timing) and `aspect`.
   Block drawing and exit 1 for a matching pair or a file-wide error without a filter. An error confined to another cut or aspect,
   or a `music` finding for a file that does not exist yet, does not stop this view. Never infer scope from formatted text.
3. One picture source per panel, in this order: drawn poses; else the built scene, if `scenes/<id>.tsx` exists (label "Built frame"); else rough positions (label "Rough position"); else none ("No picture yet").
   A `needs framing` panel keeps that status even when a built frame is shown.
4. Drawn and rough poses go in the board film. If any built frame is needed, build the view's storyboard as a second draft with blank
   stand-ins for scenes that have no file. Choose **one built frame per panel**. Look up the scene's settled time in `keyTimes` and convert
   with `firstFrame` from 028. Use it if it belongs to the panel's inclusive `[from, to]` range, otherwise use `Math.floor((from + to) / 2)`.
   Capture at that frame divided by fps, rounding up to the nearest millisecond for `captureFrames`. Record the frame number as `builtFrame`
   in the panel result and label the image with its actual moment. Map captures back by time and panel id, since `captureFrames` sorts and deduplicates.
   A scene with an error finding shows "This scene has an error", its findings are reported, and the rest is still drawn. Its scene is `finding.scene`, else the part of `finding.element`
   before the dot. In the board film, map `pose-N` back to its panel first. Any other error (a broken `theme.ts` or `direction.json` stops the build before it writes HTML): report it, draw
   nothing, exit 1.
5. Write to `<state>/boards/<id>/`: `index.html`, `board.png`, `frames/*.png`, `view.json`, `source/` (`storyboard.json`, `campaign.json` if present, `board/`).
   `id` is 8 hex digits of `sourceHash(slug).combined` + the bytes of `board/**` + cut + shape + `DRAW_VERSION`. Write in a temporary folder beside it, then rename; an existing folder with that id is replaced.
   Build into `build/<slug>~board-<id>-<pid>` and remove it at the end, also on failure.
6. If `sourceHash` or `board/**` changed while drawing: fail with `the project changed while the board was drawn. Run it again`, and keep nothing.
7. `emitResult({ id, dir, page, image, seconds, aspect, frames, panels: [{ id, scene, status, picture, from, to, rev, images, builtFrame? }], findings })`. Exit 0 unless a scene had an error.
   Text: one line per panel, then the two paths.

`view.json` is that result with paths relative to its folder.

### The page: `src/cli/lib/board-page.ts`

`boardPage(o): string`, one HTML document, images by relative path, fonts embedded, no request to any other address. litt: light and dark by `prefers-color-scheme`,
regular weights, generous space, one accent. Escape every string.

- Top: title, cut and shape, length, number of shots. Then one `<article>` per panel: its frames side by side (stacked under 700 px) with moment and time;
  beside them the shot number, name, `Frames 0–149, 5 seconds, version 9ba0e4d7`, status, camera, sound, and the question.
- Notes view (default): each frame has an SVG overlay with the safe area (dashed: `campaignFrame` for a cut; else 5%, or the social insets in 9:16) and, on the later frame, an arrow from
  old centre to new centre for every element that moved more than 2% of the frame. The same moves are written as text (`handle moves right`), so the arrow is never the only sign.
- Two buttons with `aria-pressed`: **Notes** hides overlay, status, code and notes, leaving pictures, names and times. **Phone width** shows frames 390 px wide. Without JavaScript the notes view shows.
- `alt` for a frame: its copy, joined with commas, or `Built frame of <scene>`. Visible keyboard focus. Text contrast at least 4.5:1.
- `board.png` is a 1568 px screenshot of the same page in the notes view. Do not make a second layout.

### MCP

`board` with `slug`, optional `cut` and `aspect`, queued per project like `contact_sheet`. Returns `board.png`, then each panel's images up to the usual limit. Description: when to use it, that it needs no finished scenes, and that
a board is not a check. Add it to the tool list in `prompts.ts` and one line in the director step.

## Steps

1. The option. `tests/board-draw.test.ts` (no browser): `"a draft needs its own folder"`; `"a draft leaves build/<slug> and the iterations alone"` (compare both before and after);
   `"a normal build still fails on a missing scene"`; `"a missing scene in a draft is still an error"`; `"only ct board builds a draft"`; `"a draft does not change the storyboard it was given"`. Commit: `Build: rough scenes can stand in, in their own folder`.
2. `draw.tsx`: `fitText` cases (one word, a 60-character line, a narrow box, an empty string); a pose renders its copy once, its images as data URIs, and nothing for a removed item. Commit: `Board: draws one frame from its boxes`.
3. The page, tested as a string with linkedom: `"names, copy and notes are escaped"` (`<script>` in a question and in copy); `"no address, no absolute path"` (no `http`, no `CT_ROOT`); `"a move is written in words too"`; `"private words stay out"`
   (save a phrase with `ct feedback` from plan 022; it is not in the page or `view.json`). Commit: `Board: an offline page and a sheet`.
4. The command. In `tests/browser.slow.test.ts`:
   - `"a film with no scenes can be seen"`: the `ledgerly` fixture → 5 images of 1920×1080, each with real contrast (the file's `signature()` helper; the difference between its lightest and darkest cell must exceed 10), page and sheet exist, exit 0; then `ct check` on it still exits 1 with `scene-missing`, and
     `state.json` was not created by `ct board`.
   - `"one changed panel redraws one picture"`: change panel two's camera and box → only its `rev` and images differ, byte for byte.
   - `"the revision follows the visible stack and sketch"`: swap two overlapping opaque drawings. Verify the top colour and panel revision both
     change. Replace a sketch with a different image under the same name and verify its pixels and revision both change.
   - `"a layout error only blocks its own view"`: misspell a beat only in Ledgerly's `9:16` layout. The default command reports it and
     still draws the wide board with exit 0. `--aspect 9:16` exits 1 and writes no board. Repeat on the same aspect in two different cuts,
     one with the error. Invalid board JSON blocks both.
   - `"each shape uses its own layout"`: `--aspect 9:16` → 2 images of 1080×1920, two panels `needs framing` and no image cropped from the wide ones.
   - `"built scenes appear as they are"`: `tempo` → 3 built frames; `--cut 15 --aspect 9:16` → 4; in a copy, `run.tsx` removed → "No picture yet" and `mark.tsx` removed → "Rough position", with a
     picture for the others; a copy with a broken `theme.ts` → exit 1 and the theme's own message.
   - `"a split scene gets a built frame inside each panel"`: supply a five-second 30 fps scene that switches from red to blue at 3.2 s.
     Split it at that moment in the wide board and omit the vertical layouts. In `--aspect 9:16`, assert two `needs framing` panels with
     built stills, first red at a frame in 0–95 and second blue at a frame in 96–149. Verify both times on the page and in `view.json`.
   - `"the page opens offline"`: load it with every non-file request blocked; no failed request, no console error, no sideways scroll at 390 px.
   Commit: `Board: ct board draws every shot, built or not`.
5. MCP, docs, skill, director. The MCP suite lists `board` and returns its image. Commit: `Board: MCP tool and guides`.
6. `pnpm verify`; the slow suites; `node scripts/pack-smoke.mjs`. **Look** at `board.png` for `ledgerly` (both shapes), `tempo` and `example-launch`, light and dark, at 1568 and 390 px, and attach them to the PR with one honest line each on what reads badly.

## Review focus

A draft's files surviving in `build/`. Two `ct board` runs at once. A panel id with the same name as an image already written. A word far longer than its box. An SVG with no `viewBox`, or one that points at another file.
A project with `direction.json` or its own `theme.ts`. A 24 fps film. `--cut=0`. A campaign-only shot with neither scene nor panel.

## STOP conditions

- `ct check`, `ct render` or `ct release` would have to know about boards.
- A drawn frame needs the real film's timeline to look right.
- `draft` needs more than about 15 changed lines in `buildProject`.

## Maintenance notes

- This edits `src/build`, which is in the engine hash, so every project needs one new `ct check`. Merge it right after 028 so people do that once. Say so in the PR.
- Old boards are not pruned; they are small beside snapshots. 033 freezes approved ones and adds the way back from `source/`.
- 032 adds movement between poses. It reuses `draft` and `drawPose`'s styling, but with the film's real timeline.
- 034 compares `Placed.box` with built scenes. It must not compare screenshots of boards.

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
