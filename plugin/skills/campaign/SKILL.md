---
name: campaign
description: Plan, compose and review separate timed edits of a launch for landscape, portrait, square and feed placements using ct campaign or the campaign MCP tool.
---

# One launch, several edits

Keep the same product, type, lighting and signature gesture. Give each length one job.
For Tempo the six-second bumper opens inside the moving display. The fifteen-second
demo adds the dial action. Thirty seconds earns the pause and resume by showing
that the timer holds its place. Decide what to remove before changing timing.

## Write the edit

Add `campaign.json` next to `storyboard.json`. This example uses Tempo scene IDs.

```json
{
  "aspects": ["16:9", "9:16", "1:1", "4:5"],
  "cuts": [{
    "seconds": 6,
    "intent": "Open on the countdown and hold the brand through the last tick.",
    "shots": [
      {"id":"run","duration":3,"beats":[{"id":"tick","at":1}],
       "review":[{"at":0.65,"elements":["read0"]}]},
      {"id":"mark","duration":3,"transition":null,
       "review":[{"at":2.5,"elements":["name","line","read2"]}]}
    ]
  }]
}
```

- List each aspect and each whole-second length once. Every cut runs in every listed aspect.
  Use up to 12 cuts, each 1–300 seconds. A shot references a scene once per cut.
  Optional top-level `extraScenes` accepts storyboard scene definitions with corresponding
  `scenes/<id>.tsx` files for beats unique to a longer edit.
- Override duration in seconds, beats and outgoing transition where needed. Keep beat names
  used by the scene code. A changed neighbor defaults to a hard cut. Set an explicit
  transition on the shot to add an overlap, or null to remove one. The total after
  overlaps must match seconds. Use second-based timing. Generated projects stay silent
  by default and never inherit master music or tempo. To score a cut, add optional
  per-cut `music` (same schema as `storyboard.json`) and optional `sound` (a project-local
  cue sheet JSON copied as `sound.json`) on that cut, authored for its own scene starts
  and beats. Only that cut's referenced audio files are copied into its variants, so
  changing a cut's sound invalidates only affected variants and review evidence.
- Give every cut at least one review point. Use scene-local seconds before the end
  and local ct IDs. Choose a visible detail at peak action, the proof and the final
  lockup. Tag actual type or artwork, avoiding full-stage wrappers and rotation pivots.

## Compose for the placement

In both view and motion, branch on optional `ctx.campaign`. Its `seconds` and `intent`
describe this edit and `start` is the shot's time in the edit. Use `ctx.width`,
`ctx.height` and `ctx.campaign.safe` (left, top, right, bottom, width, height, cx, cy
in stage pixels). The portrait rectangle reserves 14% on the right and 20% below.
These are working margins. Check actual platform overlays before publication.

Author the layout in the scene. For example, put copy beside the object in landscape
and stack it above the object in portrait. Recalculate camera travel with those same
coordinates. Check that the product state on each side of a cut agrees, especially
when dropping a shot. Preserve the master when ctx.campaign is absent.

## Inspect and deliver

1. Run `npx ct campaign tempo` for checkpoint sheets. Inspect the report in
   `projects/tempo/.continuity/campaign/run-*/campaign.json`. Missing, hidden, unsafe
   or small targets fail the check. The type estimate assumes a 390px phone and
   a 12px minimum. Check legibility and occlusion by eye too.
2. Run `npx ct campaign tempo --preview` for silent 12 fps MP4s. Open the generated
   `index.html` to play or scrub formats together. Compare the same
   action across widths. Watch every join. Fix the source scene or cut list and rerun.
3. Use `npx ct campaign tempo --seconds 6 --aspect 9:16 --render` for a deep check
   and full encode. Omit either filter to widen the batch. MCP tool `campaign`
   accepts slug, optional seconds and aspect, and mode inspect, preview or render.
4. Use each report slug for its own review, critique, score and release workflow.
   A successful render gives technical evidence only. Generated projects live beside
   the master and are gitignored. Changed inputs produce new project IDs. Preserve
   any manually customized derivative under another slug before regenerating.
