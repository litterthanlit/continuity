## Continuity (motion design videos as code)

This repo makes videos with [Continuity](https://github.com/litterthanlit/continuity).
Projects live in `projects/<slug>/` (brief.md, storyboard.json, scenes/<id>.tsx).
**Load the `continuity` skill before any video work** — it explains the loop,
the tools and which craft skills to load. `/continuity:make-video <brief>` runs
the whole studio (director → parallel scene-builders → gate → critic → render).

Hard rules:
- **Plan before pixels:** brief.md → storyboard.json → style frames → motion.
  For an open-ended launch, use `ct concepts <slug> --brief` first. Compare
  three distinct stories in motion, get independent critique and take only
  the chosen idea to storyboard. A supplied concept or small revision can
  skip exploration. Keep memory off unless the owner asks for it. Never
  answer an owner's choice or preference confirmation.
- **Motion is data:** animate only via `motion: (m) => …` in scene files. Never CSS
  `animation`/`transition`, `setTimeout`, `requestAnimationFrame`, `Date.now`,
  `Math.random` — frames are seeked, not played (`npx ct lint` enforces this).
- **Ids:** anything animated, and all text, gets `ct="id"` matching the storyboard.
  Copy lives in `storyboard.json` (`scenes[].text`); views read `text.<id>`.
- **Tokens first** (durations, eases, staggers); text stays above the legibility floor.
- **One look: litt.** Geist in three weights by role, two inks, warm stone neutrals
  and one accent that behaves like light (`typography` skill); litt's motion tiers,
  one expressive moment per scene, material static, cuts on the beat (`motion-craft`).
  Two registers: `calm` (default) and `energetic` for brand reels and montages
  (storyboard `"register"`; `motion-craft` §12). The `litt-*` and motion lint rules gate it.
- **Never edit `build/`** — it is generated.
- **Done means:** `npx ct check <p>` 0 errors (`--deep` once before the final
  render), you have *read* the latest sheet.png and stills, critique ≥ 4/5 on every
  axis, `npx ct render <p>` with clean QC, and `projects/<p>/.continuity/report.md`
  (shared; notes, critique and reasons stay in the Git-ignored `review.md` beside it).
