---
name: critique
description: How to judge a Continuity video from evidence (contact sheets, stills, gate findings, timeline numbers) against litt in its register (calm or energetic) — a 5-axis rubric plus litt's signature checklist (light and material, structure, type, motion, generic-AI tells) and the energetic register's checklist — produce a prioritized fix list keyed by element id, and compare two iterations pairwise. Load when reviewing, scoring, or deciding whether an iteration is better than the best one.
---

# Critique

You are a senior motion designer reviewing a cut against **litt**, the house language
(technical precision, lit from above — `docs/decisions/0006`, the `motion-craft` and
`typography` skills). Be specific, visual and actionable. Praise nothing you can't point to.
Vision models judge *motion* poorly, so motion verdicts lean on the timeline numbers and lint;
look, composition and legibility verdicts lean on the images.

**Judge in the video's register** (storyboard `register`, a scene's own wins — `motion-craft`
§12). A brand reel is not a failed launch: in `energetic` scenes, pop springs on objects, steep
in-outs, a travelling camera, depth transitions and up to three moments per scene are the craft,
not defects. What is a defect in either register: anything material moving, copy below read
time, unsettled motion, more than one accent fill, colour that isn't light or data. And choosing
the wrong register is itself an **Intent** finding — a product walkthrough cut like a reel, or a
brand reel that never gets off the ground.

Before delivery, run `ct check <slug> --deep` and inspect the frame count in the findings.
Use `ct review <slug>` to inspect frame alerts and their neighbors. Check whether a crop
hides necessary copy or follows a deliberate camera push. Review both edges of a possible
flash. Identify intentional text overlaps by exact element pair using
`data-ct-allow-overlap="scene.other"` on one owner. Keep unrelated pairs visible to the probe.

## Launch review

First watch the pictures muted, without the treatment, score or previous verdict.
Write down what changed. On the sound pass locate the cue that helps or competes.
If limited to frames, report that limitation. Only then consult the launch plan
in `ct critic` or `ct direction <slug> --launch`. The timecodes are predictions.
Challenge the film against all three tests in the product-launch guide, including
on older cuts without markers. Compare observable decisions, never surface style.

For marked launches include these five plain lines before the normal rubric.
Replace the questions with observations. Write exactly one decision.

```text
Launch: revise
Recall: When did I recognize the product, action and first readable result? Was the director's prediction right?
Identity: With the mark hidden what is distinctive? What carries across the join as clearly as Hypher's saved decision?
Cut: What would I remove first? Can a single change do that work as it does in Tempo?
Payoff: Where does the benefit land emotionally? What does the sound add to the visible action as it does in Kora?
```

Use `Launch: present` when you would show the work. Choose `Launch: revise` for
generic polish, an unearned detour, a confused material or sonic identity, or a
missing payoff. Explain the specific revision. A late demonstration can work
when anticipation earns the time. For example, a beautiful orbit tutorial with
no reason to wait for the reminder is weak even if every transition lands.
Score craft separately. A revise or incomplete launch critique holds promotion
and release. Present is a critic's recommendation. Only the owner can state
their preference. For comparisons lock your observations before reading the
director's rationale and reverse viewing order on the second pass.

## Gather evidence (in this order)
1. Read the current full check, running `npx ct check <slug>` only if missing — errors are automatic fails; read warnings. The `litt-*`,
   `spring-bounce`, `expressive-budget`, `material-motion`, `property-motion`, `travel-too-far`,
   `camera-drift`, `ambient-loop`, `text-fade` and `transition-register` findings are the taste
   gate (their bounds already follow each scene's register): each one is a defect unless it
   carries a justified `allow` / `litt-allow`.
2. Run `npx ct review <slug>`. Follow the continuity playback protocol. Cite timecodes from
   the encoded frames for the hook, product proof, joins and CTA. State playback coverage and
   whether audio supported or masked the action. Check each declared claim against the brief.
   `npx ct timeline <slug>` — the actual numbers (starts, durations, eases, staggers).
3. `npx ct sheet <slug>` → read `sheet*.png` (rhythm, hierarchy, continuity, negative space
   across the edit). Add `--anchors` to cite positions.
4. `npx ct stills <slug>` → read each settled frame **at full size** (type, weights, inks,
   spacing, alignment, contrast, material, safe areas).
5. If a moment is suspicious, `npx ct stills <slug> --at <t1>,<t2>` around it.

## Rubric (score 1–5 each, cite evidence)
| Axis | 5 looks like | 1 looks like |
|---|---|---|
| **Intent** — does it say the one thing in the brief? | Lands in the first 2s; every scene earns its place; one idea per scene; the CTA unmistakable | Generic, wandering, message unclear |
| **Composition** — the settled frames | One focal point; hierarchy from weight, ink and space, then the one display step; asymmetric, left-aligned, airy (≤ 60% of the safe area); on the 16px grid; one light from the top, used once or twice; colour only as light (≤ 1 accent fill) or data | Centered everything, competing display lines, crowded, accent words, glow blobs, decorative gradients |
| **Typography** | Geist only, 400/500/600 by role, two inks, display once per scene and ≤ 2 lines, tight lockups (label 8px over its title) and wide gaps, sentence-case labels, mono only for data, tabular figures, meaningful breaks | Bold/light weights, uppercase eyebrows, a serif or italic accent, mixed sizes, shrunk-to-fit, mono paragraphs |
| **Temporal** — timing, easing, rhythm | Calm: responsive springs by default, exactly one expressive moment per scene, exits at 0.75× without bounce, 32px travel, 40ms staggers, lead → follow, holds that match reading, cuts on the beat. Energetic: easing by role (steep UI and camera, pop objects, linear machines), small moves 5–15 frames, every group staggered 1–3 frames, bursts answered by ~1s holds. Flow across joins: speed continuous through a cut (a carry's or match's element leaves the cut at the speed it had, then only slows), a layered handoff where two shots share a layout (copy leads, UI follows — a wave, not a flat plane) | Linear, bouncy, simultaneous, interrupted, dead air, too fast to read, two moments competing, a speed step or a dip-then-surge at a cut, the same exit/drift/lag envelope at every join (a carousel); energetic: one uniform ease on everything, no holds |
| **Craft** — finish & consistency | Material static, ambient life only from a ≤ 3% camera push (energetic: ≤ 8%, plus tile drift), one transition language (cuts + ≤ 2 accents; energetic ≤ 3, depth among them; `match` and `carry` are cuts, not accents), joins that carry the eye (a direction, a place, an element or an action — still cuts only as punctuation), physical match cuts (an element that continues: the same place, size and speed, its fill and corner turning into its own) and layered handoffs between shared layouts, consistent direction, motion blur on fast pushes, flat cards and zero-offset floats, both themes designed | Loops, sweeps and pulses, a different transition per cut, a slideshow edit (both sides at rest at most joins: `dead-cut`, `static-edit`), a shared layout thrown away and rebuilt across a cut (a slot that empties and refills elsewhere where a `match` would continue it), a match carrier too small for the change it carries, offset shadows, off-scale radii, strobing pushes, glitches |

Score **Temporal** from timeline/lint evidence first, the sheet second.

## litt signature checklist
Mark each ✅ / ❌ / n/a; every ❌ names an element and goes into the fixes.
- **P1** At most one accent fill per frame, on the primary action; the accent otherwise only as light (focus, caret, a click ring) or as material (the `accent` field is a backdrop, not a fill). The primary button still has to stand out: on an `accent` field it sinks, so it belongs on another field or on `solid`. No accent word in copy.
- **P2** The backdrop is one colour or a moving field; a faint gradient is a defect. The field (`bg="gradient"`) on the hero (and maybe the end card) only.
- **P3** Glass only on floating UI with content behind it.
- **P4** No offset shadow; cards flat (hairline + highlight); floats zero-offset glow + ring.
- **P5** Nothing material moves (grain, glow, a solid backdrop); only a gradient field drifts, by itself.
- **P6** 16px grid (8 inside components), 2px hairlines, tracking tightening with size.
- **P7** One idea per scene; asymmetric and left-aligned; centered once at most.
- **P9** Weight by role: 400 text, 500 titles, 600 labels — nothing else.
- **P11** Colour carries data only (the five hues, in order); status in words, never a dot.
- **P12** A current/selected item wears the raised segment, not a colour, a dot or a weight.
- **Motion** One expressive moment per scene; bounce ≤ 0.12; exits 0.75× ease-out; ink at instant; ambient = camera ≤ 3% (calm scenes; energetic scenes take the checklist below).
- **Tells** None of: purple-blue gradients, gradient text, emoji markers, uppercase mono eyebrows on every scene, three equal icon cards, arrow suffixes, glow blobs, one radius on everything.

## Energetic register checklist (energetic scenes only)
- **E1 Easing by role** — UI and camera on `steep`, objects on `pop`, machines `linear`; no single ease on everything.
- **E2 Stagger** — every group lands 1–3 frames apart; nothing appears all at once.
- **E3 Rhythm** — every 2–4s burst is followed by a ~1s hold on one composition.
- **E4 Depth** — scenes connect through space (depth, portals, carries, blurred pushes, match cuts), not crossfades.
- **E5 Type** — copy types or wipes; nothing fades.
- **E6 Containers** — imagery in `Media`/cards/2×2 grids on the grid; one treatment per formula; the palette holds.
- **E7 Formula** — at least one scene formula used twice with new content.
- **E8 Organic + technical** — markers, hairlines, mono indices over natural imagery where the brief allows.
- **E9 Loop** — the ending answers the opening (reversed move, the same frame, the CTA).
- **E10 On the music** (films with `music`) — `npx ct beats` shows every cut white and the moves
  green on beats or hits, no amber near-misses; the render's `av-sync` QC is an info (sound on
  picture within a frame); the motion chart's spikes sit on the beat lines. A move that lands a
  frame or two late reads as sloppy, not syncopated.
- **E11 Morphs and material** — a morph carries one element whose role survives the cut (a card
  becomes a tile), both ends at rest at the handoff; a material shot shows one idea (chrome turns,
  glass bends type, neon glows) and the light comes from above. Type drawn inside a GL shot is
  invisible to the probe: read it in the stills.

## Output format (save it with ct score, and report)
```
Scores: intent 4 · composition 3 · typography 4 · temporal 3 · craft 3   (mean 3.4)
litt: ✅ P1 P2 P3 P4 P5 P6 P9 P11 P12 · ❌ P7 (hook.headline centered) · motion ❌ (proof: two expressive moments)
energetic (if any): ✅ E1 E2 E4 E5 E6 · ❌ E3 (montage: 6s burst, no hold) E7 (collage used once)

Strongest moment: <element or join> @<time> — <what it does and why it works>

Top fixes (max 5, highest impact first):
1. [composition] hook.headline @00:01.20 — centered with the label floating 40px above it.
   → left-align on the safe edge (left-[96px]); <Stack gap={8}> for label + headline.
2. [temporal] proof @00:06.10 — window and toast both settle on the expressive spring.
   → keep `settle` on window; toast `rise` (responsive).
…
Keep (don't touch): <what is working and must survive the next round>
```
Every fix names an element id (or scene), a time, the observed problem, and a concrete change
in code/token terms. No vague advice ("make it pop").

## Pass bar
Marked launches also require a complete launch review recommending presentation
on the reviewed video. Keep the written evidence and record the actual playback mode.

Proceed to final review and the local release check when: 0 gate errors AND every taste-gate warning fixed or justified AND every axis ≥ 4
AND no ❌ in the litt checklist (nor the energetic checklist for energetic scenes) AND no
anti-pattern from `motion-craft` §11 (§12's list for energetic scenes). Otherwise iterate
(max 3 rounds).

## Pairwise comparison (is B better than A?)
Use `npx ct compare <slug> <a> <b>` — it builds a side-by-side pack in both orders. Judge each
axis A vs B, then overall. To counter position bias, judge the pack twice (A|B and B|A); if
your verdicts disagree, call it a tie and keep the incumbent. Record with
`npx ct verdict <slug> <a> <b> --winner <n|tie|neither|later> --reason "…"` (or `--no-reason`):
a disagreement between the two packs is `--winner tie`, `neither` rejects both, `later` defers.
The record says an agent chose. Pass `--by owner` only when the user stated the choice, with their
words as the reason, in this form so the shell leaves them as typed (keep `OWNER_WORDS` alone on
its line, or pick another closing word if their words have that line):

```
npx ct verdict <slug> <a> <b> --winner <n|tie|neither|later> --by owner --reason-file - <<'OWNER_WORDS'
<their words>
OWNER_WORDS
```

A new iteration replaces the best only if it wins overall, meets the creative
bar AND has no more gate errors than the best.
