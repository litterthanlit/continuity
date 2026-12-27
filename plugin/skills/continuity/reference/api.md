# Scene authoring API

Generated catalog of presets, tokens, transitions and lint rules (always in sync
with the code): `reference/catalog.md` (`npx ct docs` regenerates it). The look is
litt (`docs/decisions/0006`); the `typography` and `motion-craft` skills explain
the taste behind every token below.

## Scene file contract

`projects/<slug>/scenes/<sceneId>.tsx` — file name = storyboard scene id.

```tsx
import { scene, Stage, Safe, Stack, Label, Headline, Body } from "continuity";

export default scene({
  // Static layout, rendered ONCE to HTML at build time. No state, no effects.
  view: ({ text, portrait }) => (
    <Stage bg="gradient">
      <Safe zone={portrait ? "social" : "title"}>
        <Stack gap={32} class="absolute bottom-[96px] left-[96px] max-w-[1120px]">
          <Stack gap={8}>
            <Label ct="label">{text.label}</Label>
            <Headline ct="headline">{text.headline}</Headline>
          </Stack>
          <Body ct="body">{text.body}</Body>
        </Stack>
      </Safe>
    </Stage>
  ),
  // Motion as data. Times are scene-local.
  motion: (m) => {
    m.enter("label", "fade", { at: "b1" });
    m.enter("headline", "maskUp", { at: "b1+0.08", split: "lines", ease: "expressive" });
    m.enter("body", "rise", { at: "after:headline-0.2" });
    m.camera({ scale: [1, 1.03] });
  },
});
```

`ctx` (view & motion 2nd arg): `id, text, aspect, width, height, portrait,
landscape, square, theme, typeKit, beats, duration, index, total`.

Styling: Tailwind v4 classes. litt's tokens are utilities (the same names as litt.md's own
Tailwind layer):
- colour `bg-canvas bg-surface-1 bg-surface-2 bg-surface-3 border-line border-line-strong
  text-fg text-fg-muted text-fg-subtle text-fg-disabled bg-accent text-accent-fg text-accent-text
  bg-accent-tint bg-focus text-success text-warning text-danger`, data hues
  `bg-data-{blue,amber,teal,violet,rose}` (marks), `text-data-<hue>-text` (words),
  `bg-data-<hue>-tint` (fills behind words). Opacity modifiers work: `bg-fg/12`.
- fonts `font-display font-sans font-mono` (Geist 500 / Geist 400 / Geist Mono 400) and weights
  by role `font-normal` (400) `font-title` (500) `font-label` (600). Nothing else (`litt-weight`).
- type scale `text-display text-title text-body text-small text-label` (112 / 48 / 36 / 30 / 28
  at the 1080 short side; 9:16 gets 112 / 56 / 40 / 36 / 34 automatically).
- radius `rounded-control` (8) `rounded-surface` (16) `rounded-full` — nothing else (`litt-radius`).
- depth `shadow-raised` (cards: hairline + top highlight) `shadow-float` `shadow-modal`
  `shadow-tooltip` (floating: raised + zero-offset glow + ring) `shadow-lift` (the glow alone)
  `shadow-glow` (the one primary action) `shadow-hairline` `shadow-control` `shadow-field`
  `shadow-focus` — never an offset or ad-hoc shadow (`litt-shadow`).
- material classes `ct-grid` (the technical grid; prefer `<Stage bg="grid">`) and `ct-glass` (floating UI, or `<Card glass>` over a gradient field).
- CSS vars inline: `var(--color-fg)` etc. No hex values in scene code (`litt-hex`).

**Rule:** motion owns `transform`, `opacity`, `color` (the ink channel), `filter`, `clip-path`,
`mask-image`, `letter-spacing`, `font-weight`, `font-stretch` and `font-variation-settings` on
`ct` elements it animates. Position with layout (flex/grid/absolute `left/top`), not Tailwind
`translate-*`/`scale-*`/`rotate-*` on animated nodes — wrap in a parent if you need both.

## Kit components

Layout
- `<Stage bg? gradient? grain?>` — every view's root. `bg`: `solid` (default) · `gradient` (a
  moving colour field — the hero, maybe the end card; `gradient`: `accent` (default) · `aurora` ·
  `ember`, each tuned per theme mode, or a spec; type on it is `fg`; `bg="lit"` was removed,
  `docs/decisions/0011`) · `grid` (a static 2px hairline
  grid, 96px cells, centred — collage and UI scenes in the energetic register) · `none`. A tween
  never touches the backdrop; a gradient field moves by itself.
- `<Safe zone="title|action|social|none">` — inset content area.
- `<Center>` (one short statement, once per video), `<Stack gap>`, `<Row gap>` — flex helpers
  (gap defaults to 32, litt's block gap; use 8 for a lockup).
- `<El as="div" ct="…">` — any element with an id (spans for ink emphasis: `as="span"`).
- `<Path ct d viewBox width height stroke strokeWidth>` — SVG stroke for the `draw` preset (fg by default).

Type (litt: weight and ink by role)
- `<Headline>` — the display step, 500, fg, balanced. One per scene. `size` can step down to `title`.
- `<Title>` — the title step, 500, fg.
- `<Body>` — body, 400, the grey. `<Caption>` — small, 400, the grey.
- `<Label>` — the label step, 600, the grey, sentence case (8px above its title).
- `<Emph text word>{(w) => …}</Emph>` — treat one word of storyboard copy on its own (by ink).
- `<Fit ct max min>` — single-line auto-fit for variable data (never to fit more copy).
- `<Counter ct from decimals prefix suffix>` + `m.counter(ct, { to })` (tabular figures).
- `<Typed ct caret?>` + `m.retype(ct, [...])` — the ending of a line, deleted and retyped after a
  fixed lead-in; caret `<ct>-caret`. Left-align the line so the lead-in never moves.
- `<Cycle ct words align?>` + `m.cycle(ct, { times })` — a word that flips in place (`<ct>-0…`).
  The slot is as wide as the widest word: end the line on it.

Product UI (litt's components at 2×; UI text ≥ 26px; sub-parts expose `<ct>-…` ids)
- `<Window ct title width height>` (body `<ct>-body`) · `<Browser ct url>` (`<ct>-url`, `<ct>-body`) · `<Phone ct width>` (`<ct>-screen`)
- `<Card ct>` (flat, raised) · `<Button variant="primary|secondary|ghost" size="sm|md|lg">` (primary = the one accent fill per frame) · `<Tag tone="neutral|success|warning|danger" hue?>` (status in words; a category takes a data hue) · `<Kbd>` · `<Avatar initials hue?>` (identity = a data hue)
- `<Input ct value placeholder focus?>` → type `<ct>-text`, blink `<ct>-caret` · `<Toggle ct on?>` → `<ct>-knob` x 0→32, `<ct>-on` + `<ct>-knob-on` opacity (instant) · `<Meter ct value hue?>` → `<ct>-fill` scaleX
- `<Segmented ct items active segment?>` — the selected segment raised (P12); move `<ct>-thumb` x by `segment`, `ink`/`dim` the labels `<ct>-s0…`
- `<Toast ct title body tone? width? height?>` (glass) · `<NotificationStack ct items width? rowHeight? gap?>` + `m.stackIn(ct, { at, every })` (newest on top, `<ct>-0…` in arrival order; one line per title and body) · `<Sidebar ct items active heading?>` (`<ct>-i0…`; the current item is the raised segment) · `<List ct rows>` (`<ct>-r0…`; rows `{ title, meta?, tag?, tone? }`)
- `<CodeBlock ct code>` (lines `<ct>-l0…`, litt's quiet highlighting) · `<Terminal ct lines>` (`<ct>-l0…`)
- `<BarChart ct data current? hue?>` (bars `<ct>-b0…`, `grow` from the baseline; fg 55%, the current bar fg) · `<LineChart ct data hue?>` (`<ct>-line` draw, `<ct>-dot`) · `<Stat ct value label unit? delta? deltaTone? size?>` (label above, `<ct>-label`, `<ct>-delta`; + `m.counter`) · `<Ring ct value max? size? stroke? hue? label? suffix?>` + `m.ring(ct, { at })` (a gauge: the arc `<ct>-arc` fills and the number `<ct>` counts together, to `value`) · `<DotGrid ct values from? rows? cell? gap? hue? dots?>` + `m.grid(ct, "fill" | "dots", { at, span?, wave? })` (a contribution graph, `values[col * rows + row]` in 0..1; cells `<ct>-<i>` fill on a wave, or with `from` (the before) light up from it; then the squares turn into dots sized by value). Data hues are `blue amber teal violet rose`; anything else fails the build
- `<Cursor ct class="left-… top-…">` (+ `<ct>-ripple`, the focus colour)

Imagery and annotation
- `<Media ct src width height treat? position?>` — an image in a strict container (radius 16, the
  raised edge, clipped). `src` is `assets/…`. `treat`: `mono` (default) · `contrast` · `invert` ·
  `none` — imported imagery is forced into the palette. The picture is `<ct>-img`: drift it inside
  its frame (`m.tween("tile-img", { scale: [1.06, 1] }, { duration: "linger", ease: "out" })`). Children
  render above the picture (markers, a Path).
- `<Marker ct label? side?>` — an annotation node: a 24px ring (`<ct>-ring`) with a numbered mono
  label on a canvas chip (`<ct>-label`). Absolutely placed by its centre (`class="left-[x] top-[y]"`);
  join markers with `<Path strokeWidth={2}>` and `draw` it.
- Kit UI roots carry `data-ct-ui`: their text is judged as UI imagery (`ui-glance`, ≥ 0.8s landed), not copy (`read-time`).
Shapes (`docs/decisions/0008`)
- `<Shape ct d viewBox? width? height? fill?>` — a filled outline (a logo, a mark). As one side of
  a `morph` transition pair with another Shape, it morphs its outline across the cut.
- `<Morph ct shapes={[d0, d1, …]} samples? collapse? viewBox? width? height? fill?>` — outlines that
  morph on the `morph` channel: `m.tween("mark", { morph: [0, 1] }, { ease: "out", duration: "slow" })`.
  `collapse: "into"` pours letters with no counterpart into the other shape (a word into a mark);
  the default grows/shrinks them in place (an O into an I). `samples` 600 for a wordmark.
- `textShape("Continuity", { size: 112, weight: 500 })` → the word's outline (Geist, kerned).
  `placeShape(d, { scale, x, y })` puts an outline where the layout needs it; `shapeBounds(d)`.
- Shapes clip to their viewBox. Never `overflow-visible` on an inline svg (`svg-overflow`): its
  edges then rasterise differently per worker.

WebGL shots (`docs/decisions/0009`; energetic register; each GL frame costs 70–150 ms to render)
- `<Gl ct objects={[…]} post? fov? background? exposure?>` — a full-frame three.js shot under litt's
  light from above. Objects: `{ ct, geometry, material, x?, y?, z?, rotateX?, rotateY?, rotate?, scale? }`.
  - geometry `{ kind: "extrude", path, size, depth, bevel? }` (a logo as a solid) ·
    `{ kind: "tubes", path, size, radius }` (neon along its contours) ·
    `{ kind: "plane", width, height, texture: "grid" | { text, size, ink? } }` (a card behind the
    subject; `\n` splits lines).
  - material `{ preset: "chrome" | "glass" | "neon" | "satin", color?, intensity? }` — static. Glass
    refracts the shot's plane card (give it one); neon is the accent at HDR, with `post.bloom`.
  - `post`: `{ bloom: { strength, threshold, radius }, vignette?, grain? }`.
- Objects and the camera `<ct>-camera` are timeline targets: `x y z` (px at the z = 0 plane),
  `rotateX rotateY rotate` (deg), `scale`. Camera: `x/y` truck, `z` dolly in, `rotateX/rotateY`
  orbit, `scale` zoom. Any other channel on a GL target is a build error (`gl-prop`).
- Measure a GL film with `node scripts/gl-bench.mjs <slug> [--determinism 4]`.
- Characters must exist in the vendored fonts (Latin + "CT Symbols/Arrows/Math" fallbacks: ✓ ✔ ❯ ◆ ⌘ ★ ● ■ ▲ ✕ → ← ↗ × ÷). Emoji are rejected (`glyph-missing`) — draw icons as SVG.

## Motion DSL (`m`)

Timing (`at`): seconds · `"b1"` · `"b1+0.2"` · `"end-0.6"` · `"after:headline"` · with music,
`"beat:4"` (the scene's 5th beat; `"beat:2.5"` between beats), `"bar:1"`, `"hit:0"` (its first
strong hit), with offsets (`"beat:4-0.05"`). `snap: "beat" | "half" | "bar" | "hit"` moves any
start to the nearest point; `m.music` is `{ bpm, beatsPerBar, beats, bars, hits }` on the scene's
clock (for loops: `m.music!.beats.forEach((t, i) => …)`).

```ts
m.enter(targets, preset, { at, duration?, ease?, split?, stagger?, distance?, mask? })
m.exit(targets, preset, { … })                  // 0.75× the entrance, ease out, no bounce
m.emphasize(targets, preset, { … })             // ink · dim · press
m.tween(targets, { x: [from, to], opacity: 1 }, { at, duration?, ease?, kind?, split?, stagger? })  // responsive spring by default
m.camera({ scale: [1, 1.03] }, { at?, duration?, ease?, origin?: { x, y } })   // whole-scene camera; ambient ≤ 3% (energetic 8%); origin (px) holds a point still
m.counter(target, { from?, to, at, duration?, decimals?, prefix?, suffix? })
m.path("cursor", [{ x: -272, y: -336 }, { x: 40, y: 16, hold: 0.3 }], { at })   // waypoints, px offsets
m.click("cursor", { at })                                   // press + focus ring
m.type("search-text", { at, cps: 22 })                      // typeOn by chars
m.retype("end", [text.e0, { text: text.e1, at: "b2" }], { at: "b1", caret: "end-caret" })   // type, hold to read, delete, type the next
m.cycle("tool", { times: ["b1", "b2", "b3"], ease: "steep", duration: "snap" })            // flip a <Cycle> one word per time
m.stackIn("alerts", { at: "b1", every: 0.55, ease: "steep" })                             // notifications arrive, the stack steps down as one
m.ring("score", { at: "b2", duration: "slow" })                                           // a <Ring>'s arc and number fill together
m.grid("days", "fill", { at: "b1", span: 0.8 }); m.grid("days", "dots", { at: "b2" })   // a <DotGrid> fills on a wave, then turns to dots
m.pullBack("browser", { at: "b1" })                                                      // open on a centred device's screen, full frame, and fly back to the device
m.zoomTo("site-text", { at: "b3", fill: 1.4 })                                          // camera in on any element (measured at runtime); fill > 1 is a macro
m.grid("days", "grow", { at: "b1" })                                                     // a <DotGrid> builds as dots that swell into squares, on a wave
m.retype("end", phrases, { accent: true })                                               // each phrase types in the accent and settles to ink as it lands
m.blink("search-caret", { at, until })                      // caret blink — the one loop litt allows
m.loop(target, { rotate: 8 }, { period: 2 })                // a sine swing; warns (ambient-loop) — energetic: an info, for an object that swings
m.time(at) → seconds · m.endOf(id) → seconds
m.enter("card", "whip", { at: "beat:1", dir: "left", duration: "slow", squash: 0.2 })   // energetic: whip and drift
```

- `targets`: one id or an array (auto-staggered 40ms by `list`, override with `stagger`).
- `split: "chars" | "words" | "lines"` animates parts; default stagger `char/word/line`
  (20/40/80ms); mask presets add an overflow mask automatically.
- `stagger`: token, seconds, or `{ each, from: "start|end|center|edges" }`.
- Eases: `responsive` (spring, visual 0.2s, bounce 0 — the default), `expressive` (visual 0.35s,
  bounce 0.12 — one per scene), `out` (instant tier, exits), `inOut` (camera, cursor, playhead),
  `linear` (typing, a machine turning); energetic register: `steep` (cubic-bezier(0.87, 0, 0.13, 1) —
  interface and camera) and `pop` (spring, visual 0.3s, bounce 0.3 — things that act like objects);
  `whip` (energetic: 85% of the move in ~1.5 frames, then a slow drift to rest — its snap stays
  0.05s whatever the duration; default duration `drift`, 1s); or `spring(visual, bounce)`
  (bounce ≤ 0.12 calm, ≤ 0.35 energetic).
- `squash: 0..0.5` on any tween or preset: stretches along the velocity, squashes against the
  acceleration, area kept (energetic: objects and type with mass). `whip` and `squash` in a calm
  scene warn (`ease-register`).
- Durations: `instant` 0.1 · `responsive` 0.2 · `expressive` 0.35 · `exit` 0.26 · `slow` 0.6 ·
  `linger` 1.4 · `snap` 0.3 (energetic: a decisive move on `steep`). Springs take their own settle
  time unless you pass a duration.
- Props litt animates: `x y (px) xPct yPct scale scaleX scaleY rotate opacity`, `ink` (0 the
  grey → 1 fg), `clipTop clipRight clipBottom clipLeft (% inset)`, `draw (0..1)`, `counter`.
  The engine also has `z rotateX rotateY skewX blur brightness saturate tracking wght wdth opsz
  soft blurX blurY fx` — outside transform/opacity they warn (`property-motion`) — plus `morph`
  (a `<Morph>`'s shape) and `match` (a morph transition's carrier, set by the build).
- `[from, to]` or just `to` (inherits the current value).
- `allow: ["rule-id"]` silences a lint rule for that tween — justify in a comment.

Reserved ids per scene: `scene` (the scene root; used by transitions), `camera` (wrapper used by
`m.camera`), `bg` (the backdrop — static), and `reveal` / `fx` (layers a transition may add).
Using them in a view is a build error (`reserved-id`).

## Storyboard (`storyboard.json`)

For launches mark four beats with an optional `launch` property, for example
`{ "id": "turn", "at": 1.2, "launch": "action", "note": "The index lands on 25." }`.
Once used, include each of `hook`, `action`, `result`, `payoff` exactly once
in that order across the film. Times may coincide and must fall inside the shot.
Run `ct direction <slug> --launch` to see the resolved plan. See product-launch
for the creative tests and critique for the written recommendation.

```json
{
  "title": "…", "logline": "…",
  "format": { "aspect": "16:9 | 9:16 | 1:1 | 4:5", "fps": 30 },
  "theme": "litt-dark | litt-light",
  "type": "litt",
  "register": "calm | energetic",
  "music": { "src": "assets/music.wav", "start": 0, "offset": 0, "volume": 1, "fadeOut": 0.4 },
  "scenes": [{
    "id": "hook", "duration": 2.8, "intent": "…",
    "beats": [{ "id": "b1", "at": 0.2, "note": "the statement lands" }, { "id": "hit", "at": { "beat": 2 } }],
    "text": { "headline": "…" },
    "elements": [{ "id": "headline", "role": "headline", "anchor": "A4:D5" }],
    "motion": "director notes for the builder",
    "transition": { "type": "dip" },
    "register": "energetic"
  }]
}
```
Element roles: `headline title body label caption cta stat logo ui decor media`.

Music (`docs/decisions/0008`): `music.src` is an audio file in the project (WAV keeps timing exact);
`start` is where it starts in the video, `offset` how far into the track; `stop` cuts it dead so an
end card lands in silence (`{ "scene": "end" }` once the cut or transition into it has landed,
`{ "scene": "end", "at": { "beat": 1 } }` from the scene's start, or video seconds; a 10 ms fade
takes the click off, `fadeOut` makes it longer); `bpm` / `downbeat` (a
track time on a bar line) override the analysis when it hears half time or a pickup. With music, a
scene's `duration` may be `{ "beats": 8 }` or `{ "bars": 2 }` — it ends exactly on that beat, so
the cut is on the music — and a story beat's `at` may be `{ "beat": 2 }`, `{ "bar": 1 }` or
`{ "hit": 0 }`. `npx ct beats <slug>` shows the grid against the edit; the render mixes the track
in and its QC checks the sound lands on the picture (`av-sync`). Without music, `bpm` is a bare
grid for `cut-off-beat`.
`register` (top level, default `calm`; a scene's own wins) sets the motion's energy and the lint
bounds — `catalog.md` → Registers, motion-craft §12.
Scene `duration` includes the outgoing transition overlap; the next scene starts
`duration − transition.duration` later. A scene's incoming and outgoing transitions must fit
inside it together.

Transition params (validated per type; `duration` defaults per type): `ease` (token or
`[x1,y1,x2,y2]`) · `dir` (`left|right|up|down`: push, wipe, carry; `in|out`: depth, portal) · `angle` + `feather` (wipe) ·
`blur` (push/pushUp: `true` = speed-matched, number = σ px, `false`) · `pairs` (morph, match: `["logo"]`
for the same id in both scenes, `[["card", "tile"]]` for outgoing → incoming; a match measures each
pair at prepare: place and size, the partner's last-frame velocity when it moves ≥ 60 px/s — the
element leaves the cut at that speed and travels to its place on one curve per axis that ends at
rest, so put it ⅓–⅔ of speed × duration along the travel or it must speed up after the cut — and
its fill, between two opaque solid fills only, and corner radius, which turn into the element's
own) + `squash` + `arc`
(morph: a bend of the path, −0.5..0.5). A morph pair must be at rest at the handoff: no entrance
on the incoming element or its children during the morph (the carrier holds its built state).
`via` (portal: the element the camera goes through — the outgoing scene's with `dir: "in"`, the
incoming scene's with `dir: "out"`; measured at prepare, so the window stays locked to it) ·
`distance` (carry: % of the frame the camera travels through the cut; default 8, ≤ 15 calm) ·
`layers` (carry, push, pushUp: `true` = a layered handoff — each top-level element with a role
shifts on top of its scene by its depth (copy 1.0 / ui 0.6 / decor+media 0.35) × 8% of the frame on
each side of a push, and twice that in a carry, split across the cut; in a wave ordered by `anchor`
along the travel; motion-craft §8).
Types, defaults and ranges: `catalog.md` → Scene transitions.

## Brand accent

litt has one accent per project; Litt's own is cobalt. For a client, `projects/<slug>/theme.ts`:
```ts
import { defineTheme } from "continuity";
export default defineTheme("litt-dark", {
  colors: { accent: "#…", "accent-text": "#…", "accent-tint": "#…", focus: "#…" },
});
```
Keep the accent a fill that reaches 3:1 on the canvas with `accent-fg` at 4.5:1 on it, and
`accent-text` at 4.5:1 on the canvas. The neutrals, type and material stay litt's. A `theme.ts`
must `export default` its theme; one that does not fails the build.

A brand kit (`defineKit`) exists for the rare brand that needs it:
```ts
import { defineKit, defineTheme } from "continuity";
export default defineTheme("litt-dark", {
  type: defineKit("litt", { name: "acme", roles: { display: { weight: 600 } } }),
});
```
It applies whatever the storyboard's `type` says (`ct new` writes `"type": "litt"`); a scene's own
`type` still overrides it for that scene. Families come from the registry: keep Geist and Geist
Mono for litt. For an approved external identity only, a project theme can use `fonts.fraunces`
or `fonts.fredoka` for display.

## Visual storyboard

Write `board/board.json` beside the film sources. Validate with `ct lint <slug> --storyboard`.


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
- `place` values: a box, `{ box, text?, layer?, bend? }`, or `null` (gone). `text` names a key in the scene's `text`; without it the element's own id is used
  if that key exists. The copy itself never appears in `board.json`.
- A frame may instead have `"sketch": "file.png"` (from `board/art/`: svg, png, jpg, webp), with `place` optional.
- Give a frame its own `focus` to direct the eye to a placed element. In the annotated view a blue outline marks the target. Clean view hides it.
- Put `"bend": [0,-12]` on a destination box to arc 12 percentage points above a straight move at its midpoint. Positive Y goes down. Both drawings need the same element. This applies to one incoming move. For production `m.formation` uses pixels, so multiply X by frame width / 100 and Y by height / 100.
- Use an integer `layer` from −1000 to 1000 for occlusion. Larger numbers sit in front. The default is 0 for art and 1 for copy. The animatic interpolates depth between poses and carries the last explicit layer until changed or removed. Sketches stay behind everything.
- `camera.move`: `hold | push | pull | pan | tilt | orbit | handheld`.
- `frames` may be missing only if `layouts` has an entry. Layout keys: a shape, or `"<seconds>s <shape>"`. The film's own shape alone is
  an error (`put these in "frames"`).


Use one panel per shot in scene order. Poses advance strictly in time. Missing items carry through a panel, null removes an item, and each panel starts fresh. Start and end are inside transition overlaps on the clear side. A cut-specific layout wins over an aspect layout. Other shapes need their own drawings. Keep film assets outside the planning folder.

### Planning art and footage

Add an optional `assets` map alongside `draw` in `board/board.json`. Every key names a declared scene element. The brief appears on the annotated board and in the critic packet. Keep sourcing notes out of the brief. Source, rights and file details stay in the project and worklist, including in archived source files.

```json
{
  "assets": {
    "open.wing": {
      "kind": "illustration",
      "brief": "Draw a folding copper wing. Keep the hinges legible against the dark sky and leave the left third clear for the title.",
      "source": "Studio drawing",
      "rights": "Original artwork for this project",
      "file": "lib/wing.tsx"
    }
  }
}
```

Start with `kind` (illustration, photo, footage, cutout, graphic, ui or model) and `brief`. Run `ct assets <slug> --json` for every declared asset plus any unbriefed `media` element. The largest drawn width and height in each panel, layout and cut guide sourcing. Check camera crops and zoom separately. A sketch alone supplies no element measurements.

Keep the final file under `assets/` or `lib/`. Inspect the file and verify its usage rights before copying the reported `actualSha256` into `sha256`. The command never changes a pin. Use `ct assets <slug> --require` (MCP `shot_assets` with `require: true`) to fail on an empty list, missing briefs, missing source or rights notes, or an unpinned, missing, empty, linked or changed file. This checks the listed bytes and the presence of notes. It cannot certify licensing, embedded dependencies, creative merit or use in the final edit. Continue to run `ct proof` and review the render.

## Moving groups and connections

Draw the hub and all members around a common layout centre. In the example the hub and the
two upright instruments start centred in a 1920 × 1080 stage. Put the lines first so the opaque
faces cover them. Choose a higher z-index on the hub to keep the readout in front throughout.

```tsx
import { Connection, El, Stage, scene } from "continuity";

export default scene({
  view: () => <Stage>
    <Connection ct="hand" from="hub" to="moon" bend={0.12} />
    <Connection ct="needle" from="hub" to="sun" />
    {["hub", "moon", "sun"].map(id =>
      <El ct={id} key={id} class="absolute rounded-full bg-fg"
          style={{ left: 904, top: 484, width: 112, height: 112,
                   zIndex: id === "hub" ? 250 : undefined }} />)}
  </Stage>,
  motion(m) {
    m.orbit(["moon", "sun"], { radius: [520, 260], phase: 15, sweep: 190,
      depth: 0.18, stack: 110, duration: 2, ease: "out" });
    m.formation([
      { target: "moon", x: 520, y: -160, scale: 1, bend: [0, -180] },
      { target: "sun", x: 520, y: 160, scale: 1 },
    ], { at: "after:moon", duration: 0.8, stagger: 0.04 });
  },
});
```

- Both group moves default to simultaneous starts, `slow` duration and `inOut` easing. Each
  member owns a normal timeline move. Time them from beats or use `after:` on the last member.
- Orbit uses a radius in px or separate radii, optional `center: [x,y]` offsets, `phase` and
  `sweep` in clockwise degrees from the right, and `spacing` in degrees between members.
  Defaults are zero phase, a full turn and even spacing. Use a negative sweep to reverse it.
  `depth` varies scale about 1 by the given fraction (0 ≤ depth < 1). Optional `stack` varies
  the CSS z-index by ±100 across the orbit. Position members as siblings in one stacking context.
- Formation inherits earlier positions and moves to layout-relative offsets. Its optional
  `bend` is the midpoint displacement in px. Set `scale` and `layer` to restore them after an orbit.
- Connection tracks local DOM ids in the same scene. `start` and `end` are normalized anchors
  on the transformed bounding boxes, defaulting to their centres. `bend` offsets the midpoint
  perpendicular to the line by a signed fraction of its length. Animate `draw` or `opacity`
  on the line. Use a flat overlay for the path. Endpoint geometry is measured after motion on
  every seek. Check the densest frame and the handoff for crossed labels and tangled lines.

## Compositing local footage

Use `Footage` for pre-cleared video plates, recordings and cutouts. Name the source,
creator, permitted use, source in-point and any modification in the project notes.
A recording of a prototype still needs illustrative product bindings.

`ct check` samples text contrast every half second during footage, including one sample for a short clip outside a transition. The timeline treats the clip as authored activity only during its delivery window. Use the encoded motion chart and playback to catch frozen footage, abrupt cuts and legibility problems between samples.

```tsx
<Stage>
  <Footage ct="view" src="assets/horizon.mp4" offset={2} at={0.5}
    duration={3} rate={0.75} fit="cover" position="50% 30%"
    style={{ left: 720, top: 180, width: 720, height: 720, borderRadius: "50%" }} />
  <Headline ct="title">{text.title}</Headline>
  <Footage ct="foreground" src="assets/cutout.mov" alpha />
</Stage>
```

- Paths must be regular local files under `assets/` (MP4, MOV, WebM). Audio is discarded.
  Mix sound separately. Use an alpha-bearing source such as ProRes 4444 or VP9 with
  `alpha` for transparent foregrounds. A missing track, linked file, impossible time
  window or incomplete decode fails the build.
- `at` is the scene-local start. `offset` is the in-point in source seconds.
  Both default to zero. `duration` defaults to the rest of the scene, `rate` to 1.
  The picture is visible from start inclusive to end exclusive. Use `cover` (default),
  `contain` or `fill`. The outer layer fills its parent by default. Give it a size for
  a window. Animate its `ct` like any other visual, including insets and corner radius.
- The build uses FFmpeg to sample the requested interval on the delivery clock.
  Allow scratch space under the build directory for one high-quality JPEG per frame,
  or one RGBA PNG per frame for alpha. Trim clips and use appropriately sized sources.
  A standalone visual capture must await `window.__ct.seek(t)` after `window.__ct.ready`.
- Check a still before, during and after the move. Watch the encoded shot at speed.
  Compare against the source, particularly a retimed action, the first visible frame
  and the last useful frame. Check text against the brightest and darkest frames.

## 4K delivery

`ct render <project> --resolution 4k` (MCP `render` with `resolution: "4k"`) keeps the
layout at 1920 × 1080 or 1080 × 1920 and captures it at twice the device pixel density
in Chrome. Supply high-resolution source imagery and footage. Existing raster assets and
fixed-resolution canvases retain their own detail. Square, 4:5 and GIF use native output.

Look for `out/<project>/latest-4k.mp4` or `latest-4k-draft.mp4`. The unqualified
`latest.mp4` stays at the original size. The last promoted final is the iteration's
delivery. Render the desired master last, inspect its encoded dimensions and run
`ct review` and scoring on that exact file before sign-off. A previous encode's playback
review does not transfer to a different file.
