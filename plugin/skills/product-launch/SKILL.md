---
name: product-launch
description: Product launch / feature announcement videos in litt (Linear, Vercel, Stripe, Raycast lineage) — narrative structure, UI choreography with the video-scale litt UI kit, cursor acting, data reveals with colour that carries data, device framing, the backdrop, pacing and copy. Load with motion-craft and typography when the video shows a product or interface.
---

# Product launch videos, in litt

The product is the hero; motion explains it. Every move answers "what does this let me do?" —
never decorates. litt's way: the product is placed, not thrown; the UI is precise and quiet;
colour appears only as light (the one primary action) or as data.

## Direct the launch before drawing

Use the three films as tests of judgment. Their surfaces belong to their brands.

| Film | What works | Test your treatment |
|---|---|---|
| Hypher | The same decision leaves one terminal and appears in another. Even the logo carries the transfer. | What exact detail can viewers follow across a cut? |
| Tempo | A finger's worth of rotation turns 25 into 24:59. The first second proves the timer started. | Can one readable change replace an entire explanation? |
| Kora | A tap becomes a waveform, then slices, then a performance. | What signature gesture makes sense muted and gains meaning with sound? |

### Test three stories

For an open brief, run `ct concepts <slug> --brief` before any storyboard.
Use the returned template. For an already chosen story or a small revision
go directly to launch beats. Use memory only at the owner's request. For
each recalled reference, write a private note on where each idea honors
it or why the exception earns its place. Never include these notes in a test.

Sketch three genuinely different ways to show the benefit. Include a version that
opens directly on the action. Cover the wordmark, remove the most expensive shot,
and try playing the story without the track. Reject a route if any competitor could
use the sequence unchanged, if its visual language keeps resetting or if the
viewer can describe the effects more easily than the result. In treatment.md
name the surviving idea, what you cut, the recognizable detail carried through,
the desired feeling and what a viewer should remember. Keep an unexpected choice
when it serves the brand. A different palette or camera angle alone is a pilot.

Keep the evidence, format, duration and production budget constant. Fill
every field in the template. For each story identify the riskiest question
and build just that moment. Store `concepts.json` and three equally long
silent 2–8s H.264 MP4s together outside production. Give each a flat lowercase
filename and a `posterAt` in seconds from its first frame. Use a valid profile
from `ct direction`. The public manifest must contain no private references.

1. Use `ct concepts <slug> --file <path/to/concepts.json>`. Give the independent
   concept critic just the printed clips, public brief and blank review template.
   Import their JSON with `--review <private-path>`. Revise interchangeable
   stories, replace their tests, reimport and get a new review. Sampled notes
   can guide a revision. Choosing a winner needs a full independent viewing.
2. Share the offline page. The owner's saved note is a draft. Only the owner runs
   `ct concepts <slug> --choice <path>` and confirms in a private terminal.
   A rejection stops development. For an explicitly unattended job only, the
   director can write the same format and use `--unattended <path>` for an agent pick.
3. Check `ct concepts <slug>` for the decision. Use `--develop <fresh-slug>`
   to seed the winning direction, treatment and storyboard. Review the
   four rough compositions, restore approved product sources, mark illustrative
   copy, and refine the timings. Continue under the new slug. Keep other
   concepts, notes and private preference data out of production.

### Mark the launch beats

For new product launches add an optional `launch` property to four storyboard
beats, once each, in film order. Mark the first visible promise (`hook`), user
gesture (`action`), readable state change (`result`) and felt benefit (`payoff`).
Use a beat note to predict what is visible. Two moments can coincide.

```json
{ "id": "turn", "at": 1.2, "launch": "action", "note": "The index clicks into 25." }
```

Run `ct direction <slug> --launch` (MCP direction with launch=true) before scene
code. Check the planned times against the animatic, including overlaps. Defend
every second before the action or shorten it. There is no universal deadline.
On the encode the critic must verify this plan independently. See the launch
review in the critique guide. Older unmarked projects keep their existing gates.

## One possible structure for a longer multi-feature brief (20–60s, 16:9)
1. **Cold open (0–3s):** the problem or the promise in one line, or a striking product moment.
   First motion ≤ 0.2s.
2. **Reveal (3–8s):** the product is placed — the window `settle`s (the scene's one expressive
   moment), on the hero's moving field or the solid canvas. Name it.
3. **Features (3 × 4–7s):** ONE feature per scene: a title (≤ 6 words) + the UI doing that one
   thing. Show, then tell — UI action first, the label after.
4. **Proof (3–5s):** a number (`Stat` with a delta in words), a logo row, a quote, a before/after.
5. **End card (3–4s):** the name, one line, the CTA. The one centered statement. Hold ≥ 1.5s.

## The UI kit is litt at 2×
- Real UIs are illegible on video, so the kit rebuilds litt's components at 2×: 28px UI text,
  88px controls, 2px hairlines, 8/16px radii (`src/kit/ui.tsx`; gallery: `projects/_kit`).
- Show 3–6 rows, not 30. Fake data plausible and on-message.
- One UI surface per scene; go deeper with the camera rather than cramming.
- **Colour stays off chrome (P11).** Window dots are neutral; nav, rows and borders are neutral.
  Status is a word (`Tag tone="success"`), never a dot. A category or a person takes a data hue
  (`Tag hue`, `Avatar`), in the fixed order. Charts are quiet: bars at fg 55% with the current
  one in fg, a line in fg; a data hue only when the series has a colour elsewhere.
- **Selected is a raised segment (P12):** the current nav item (`Sidebar active`) and a
  segmented control's selection (`Segmented`) wear surface-raised + hairline + highlight, never
  the accent, a dot or a weight change.
- **One accent fill per frame (P1):** the primary `Button` (with its glow) is the only one. A
  switch fills with fg, never the accent. Focus (a field's ring, the caret, the cursor's click
  ring) is the accent as light.
- **Depth (P4):** cards flat (`Card`, `shadow-raised`); windows and toasts float with a
  zero-offset glow and ring; the toast is glass because content passes behind it.

## Choreography patterns
| Moment | Pattern |
|---|---|
| Product placed | `enter(window, "settle")` — up 32px from 0.98 on the expressive spring. No tilt, no fly-in |
| Content loads | the container lands, then rows cascade `enter([...rows], "rise", { at: "after:window-0.3" })` (40ms) |
| Focus a region | `m.camera({ scale: [1, 1.2], x: […], y: […] }, { ease: "inOut", duration: 1.4–2 })` — zoom to the thing, hold, then act |
| Cursor acting | `m.path` in eased legs (`slow`), **pause 150–300ms before clicking**, `m.click`, then the UI answers within 100–200ms |
| Typing | `m.type(id, { cps: 18–24 })` + `m.blink(caret)` on a focused `Input`; results appear after typing ends |
| Toggle | knob `x 0→32` and the `-on` layers' opacity at the instant tier |
| Selection moves | a `Segmented` thumb `x` on the responsive spring + `ink`/`dim` on the labels |
| Data | `m.counter` (`linger`); bars `grow` from the baseline (40ms apart); a line `draw`s then its dot fades in; never animate the backdrop |
| Chart + playhead | reveal the chart with `wipeRight` on a wrapper (tracks x exactly), same start/duration/ease as the playhead's `x` |
| Confirmation | a `Toast` `rise`s (responsive) after the action that caused it |

Cursor acting rules: never teleport; eased legs ≤ ~900px; enter from an edge or fade in near
the first target; hide it when it has nothing to do.

## Framing
- The window at 70–85% of the frame width when it's the hero; 50–60% beside a title (title
  left on the safe edge, UI right — columns 1–5 and 7–12).
- The moving gradient field (`bg="gradient"`) sits behind the reveal and maybe the end card; the
  feature scenes sit on the solid canvas so the UI reads. A `<Card glass>` floats over the field.
- No 3D tilts or perspective flourishes; depth is surfaces stepping and the zero-offset float.
- Ambient life is the camera's ≤ 3% push; never floating cards or breathing glows.

## The energetic UI run (motion-craft §12)
A launch stays `calm`; a **brand reel or a recap** that shows product goes `energetic` — or a calm
launch gives one chapter to an energetic "UI run" (scene-level `register`). There the UI moves
like an interface, not like an object:
- Fast cuts and slide wipes between surfaces (`push`, `blur: true`, `ease: "steep"`, 0.3–0.4s;
  `wipe` with `ease: "steep"`), 1–2s per surface, then a ~1s hold.
- Panels and rows on `steep` with `duration: "snap"` (9 frames), staggered 1–3 frames; charts
  `draw` / bars `grow` on `steep`; search results stack row by row; a highlight block sweeps
  across the matched text (the selection-block recipe). Queries type on (`m.type`, linear).
- `pop` only for what acts like an object over the UI — a sticker, a badge, a marker — never
  for windows, rows or chrome.
- **Zoom in, cut on the match.** Go in on the one thing to read (`m.zoomTo(id, { fill })`; above 1 is
  a macro) and back out; carry an element across a cut with a `match` transition instead of fading.
- **One phrase, one UI.** The sentence narrates and the UI proves it: a fixed lead-in ("Your
  website is") stays still while `m.retype` deletes the ending and types the next claim, and each
  claim's UI lands with its last key and leaves as it is deleted. Give each phrase its beat
  (`{ text, at: "b2" }`); the `retype-hold` lint keeps every claim on screen long enough to read.
  `accent: true` types each claim in the accent, like live input, and settles it to ink as it lands.
  It is a deliberate exception to P1 (no accent word in copy), and critics count it as one: use it
  only when the brief asks for that look, and say so in the brief.
  Three or four claims, never more.
- A name reveal can flip a `<Cycle>` through stand-ins on the beats and land on the product
  (`m.cycle`); end the line on the slot. A reward beat stacks notifications in (`m.stackIn`), in a
  `<Phone>` for a lock screen: the stack steps down as one, so cards never cross. A score is a
  `<Ring>` (`m.ring`): the arc and its number fill as one, so the figure never disagrees with it.
  A grid can also build as dots that swell into squares on the wave (`m.grid(ct, "grow")`), the way
  a contribution graph fills in. A before and after over time is one `<DotGrid values={after} from={before}>`: the sparse before
  is on screen, `m.grid(ct, "fill")` lights it up to the after on a wave, then `"dots"` turns the
  squares into dots sized by each day: one series, one data hue (never the accent).
- **The reveal that explains scale.** Open a scene on the product's own screen, full frame, and
  fly back to show the device it lives in: put a `<Browser>`, `<Window>` or `<Phone>` in the
  frame's centre (`<Center>`) and `m.pullBack(ct, { at: "b1" })`. The pull-back is the scene's
  reveal: give it its own beat after the cut lands, never under a transition (a `pixels` or
  `depth` into the scene hides it). The scene before it can cut
  straight in when it ends on the same flat surface as the screen. Then load the content and push
  in on the action with `m.camera` (a pan never wider than its zoom: `camera-edge`).
- **End on silence.** Cut the music at the end card (`"music": { …, "stop": { "scene": "end" } }`;
  it waits for the transition into the card to land). The silence is the full stop, but the frame
  still breathes: a caret blinks on a typed URL (`m.blink`), or the camera pushes ≤ 3% over the
  hold. An energetic hold past ~1.6s with nothing moving is `dead-air`.
- **Devices fit or bleed.** A Window, Browser or Phone sits inside title-safe (a Phone in 16:9 is
  at most ~470px wide) or bleeds off the frame by a fifth or more on purpose; one that grazes the
  edge is `frame-edge`.
- Surfaces sit on `bg="grid"`; screenshots of real product go in `Media` (`treat="none"` for
  your own UI, which is already in the palette).

## Copy
Title = benefit, not feature ("Ship reviews in minutes", not "Review module"). One supporting
line max, in the grey. Labels on UI are part of the picture and must be on-message too.
Sentence case everywhere.

## Pacing
Feature scenes 4–7s: ~1s title in, ~2–4s UI action, ~1s hold. Transitions: cuts on the beat
between features, or `push` with `blur: true` in reading order when the features are steps in
one flow; `crossfade` for the same surface in a new state; a `dip` before the end card. Two
accent types at most.
