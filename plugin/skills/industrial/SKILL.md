---
name: industrial
description: Direct and critique a physical instrument launch through one legible control, a measured response and a product reveal. A companion to Continuity's litt rules.
---

# Industrial study

Use this for an object with a meaningful physical action. Start by naming the
control, what changes, and how the viewer can see that change without sound.
If the brief supplies only a logo or a dashboard, choose another treatment.

## Before drawing

Get a released product view or a dimensioned sketch, the control limits, and
two real states. Separate approved details from fictional studies. Never
invent a port, measurement, material or mode for a real product. A dial that
cannot turn on the physical object cannot turn in the film.

Write the shot plan around three decisions.

1. **Control.** Establish the fixed scale before the pointer moves. Track one
   contact point. At full speed a viewer should be able to predict where it
   stops. Keep the start and stop visible for at least six frames each.
2. **Response.** Cut from the settled index to the matching value. Give the
   viewer a full state change before pulling back. Keep the display attached
   to its housing during the entire move. Use one transform for the assembly.
3. **Identity.** Reveal the silhouette, let it settle, then make room for the
   name. Carry the last physical state across the join. Keep the last phrase
   short enough for one breath and give it two seconds of clear screen time.

## A visual specification for Tempo

- **Construction.** One world unit equals one centimetre. One centimetre is
  100 stage pixels before framing. Model the lip, gasket and bevel at actual
  depth. The bezel stays fixed and the index rotates around the spindle.
  The projected dial stays circular under the overhead camera.
- **Material.** Warm ABS, matte dial, smoked display, one aluminum edge.
  Light from upper left with broad fill opposite. Ground the object with a
  short contact shadow and a softer, longer cast shadow in the same direction.
  Check the object at a thumbnail size before adding surface detail.
- **Signal.** Warm gray field, nearly black text. Use orange for input and
  feedback. The stationary scale is ink. Leave empty background empty.
  No technical labels in unused corners, glowing outlines or decorative grids.
- **Type.** Use the litt kit. At 1920 × 1080 the wordmark is 182 px at 500
  with −12 px tracking. The supporting line is the 48 px title step at 400,
  optically inset 9 px from the T. The embedded numerals use seven segments.
  Keep small engraving incidental. The film must read without it.
- **Timing.** Tempo's 60 divisions give six degrees per minute. At 30 fps,
  two frames per detent put the 25th click on frame 56, following six frames
  of rest. Use linear travel only during the mechanical turn. Ease the camera
  into the pullback. Keep ticks dry and centered on the changing digit.
  No extra whoosh on the cut. Proof the result with audio, then muted.

## Curate two takes

In a checkout, run
`npx ct direction tempo --scene run --a material --b enterprise`.
The first take holds on the digits, the other keeps the whole device in view.
For a new product, author both camera paths in scene code. Conserve dimensions,
control state, identity and shot duration. Inspect the paired clips and the
comparison sheet. A report of changed motion cannot decide which take works.

Watch once at 390 px wide. Cover the name. Ask a fresh viewer what moved,
what value it reached and what the product did next. If they miss the value,
hold the display or move closer. If they cannot describe the object, return
to the full silhouette sooner. Recheck the joins and final encode after edits.

## Acceptance

Reject the cut for a slipping pivot, an unsupported state, two readouts lit
at once, a reversed shadow, a click more than one frame from its event or
any essential text cropped at the hold. Apply the standard five-axis review
and full release checks. Record the winning take and a specific reason in
direction.json. Keep experimental studies in their project until a human
reviewer approves the film and its design constraints for reuse.
