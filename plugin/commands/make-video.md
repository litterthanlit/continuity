---
description: Make a motion design video end-to-end from a brief — director → parallel scene-builders → gate → critic → iterate → render.
argument-hint: <brief text or path> [--slug name] [--aspect 16:9|9:16|1:1|4:5] [--theme litt-dark|litt-light]
---

Make a state-of-the-art motion design video for this brief:

$ARGUMENTS

You are the orchestrator (only you can spawn subagents). Load the `continuity`
skill first and follow its loop exactly.

Agent names: `director`, `board-critic`, `scene-builder`, `critic` — when Continuity is installed as
a plugin they are namespaced (`continuity:director`, `continuity:board-critic`, `continuity:scene-builder`,
`continuity:critic`); use whichever form your agent list shows.

0. **Toolchain.** If `npx ct doctor` fails because `ct` isn't installed, run the
   `/continuity:setup` steps first (install `@litterthanlit/continuity`, `npx ct init`).
1. **Setup.** Pick a kebab-case slug (or use `--slug`), aspect (social → 9:16,
   launch/product → 16:9) and theme (`litt-dark`, the default, or `litt-light`;
   the look is litt either way). `npx ct new <slug> --aspect … --theme …`.
   Put the brief in `projects/<slug>/brief.md`. Ask the user only if the core
   message or audience is genuinely unknowable; otherwise assume and record.
2. **Direct.** Spawn the `director` subagent with the slug and brief.
   For an open-ended launch request the concept manifest first. Skip exploration
   for quick jobs, small revisions or a supplied concept. Follow the product-launch
   guide. Scaffold one temporary one-scene project per route. Give each
   `scene-builder` its isolated storyboard and one risky interaction.
   Render equal-length drafts, remove audio and package with `ct concepts`,
   then send the public brief, clips and blank review template to a fresh
   `concept-critic`. Resolve revisions and re-screen before the owner decides.
   A sampled review is preliminary. A rejection reopens the ideas. Never
   enter an owner's challenge. Reserve `--unattended` for explicitly unattended
   work. Use `--develop` to create the winning project's sources, then use
   that new slug throughout production. Have the director refine the seed.
   Check its storyboard for one idea per scene, copy budget, read times and a clear arc.
   `npx ct lint <slug> --storyboard` must pass.
   If the owner explicitly requests creative memory for this launch, pass
   that permission only to the director. Keep the references and the owner's
   past choices out of builder and critic prompts. Never answer a memory
   confirmation or a screening vote for the owner.
3. **Pilot first.** Dispatch one builder for the key interaction with the two proposed
   profiles. Run `npx ct direction <slug> --scene <id> --a <profile> --b <profile>`.
   Compare both clips and the sheet, record the winner and reason in direction.json.
   Give all builders that file.
   **When planning review is requested**, follow the skill's storyboard review steps before dispatching more work. For each requested cut and shape, spawn a fresh `board-critic`, resolve blockers, and run `npx ct animatic <slug>`. Present the board and animatic together for a standard review. Flagship reviews may split look, composition and timing. Wait for the owner's own interactive decision. Never enter a challenge or approve for them. Confirm `npx ct board-review <slug> --require` succeeds before proceeding. Give builders the approved board digest, panel IDs, neighbouring states, timings, cues and permitted variations.
   For the remaining scenes, spawn one `scene-builder` per scene in a single message
   (they work on separate files and queue for the browser automatically). Give each:
   slug, scene id, the storyboard entry, and the shared-layout rule ("put shared
   components in projects/<slug>/lib/ — only the first builder creates them; others
   import"). If the scenes share a layout, write `lib/` yourself first.
4. **Gate.** `npx ct check <slug>` on the whole video. Fix cross-scene issues
   (transitions, continuity, overlaps) yourself or re-dispatch a builder.
5. **Critique.** Require encoded draft review before scoring. Spawn the `critic` subagent. It scores 5 axes plus litt's signature
   checklist and returns ≤ 5 fixes. After it returns, here and at every re-critique,
   `npx ct status <slug>` must show the newest review with its critique; if it is missing
   (no review, or `critique missing`), ask the critic to save it before fixing anything.
6. **Iterate (max 3 rounds).** Apply the fixes (dispatch builders for scene-local
   fixes), gate, re-critique. If a round scores lower, `npx ct compare` the two
   iterations, record a `verdict` (`--winner tie` if the two packs disagree; `--by owner` only for a
   choice the user stated, with their words as the reason), and `npx ct restore <slug> best` if needed.
   Proceed to final review when the gate has 0 errors, the litt warnings are fixed or justified, and
   every axis ≥ 4. For marked launches require the completed launch critique and a
   `Launch: present` recommendation on this encode. A revise holds even at 5/5.
   Pass their words this way, so the shell leaves them as typed (keep `OWNER_WORDS` alone on its
   line, or pick another closing word if their words have that line):

```
npx ct verdict <slug> <a> <b> --winner <n|tie|neither|later> --by owner --reason-file - <<'OWNER_WORDS'
<their words>
OWNER_WORDS
```
7. **Deliver.** Run `npx ct check <slug> --deep` and `npx ct render <slug>`.
   Ask the critic to review and score this final encode, preserving the deep gate.
   Run `npx ct release <slug>` then `npx ct report <slug>`. If playback is unavailable
   or release fails, list the blockers and label the cut unapproved. Send the user the MP4, the contact sheet and the
   report summary (scores, known issues, what you'd do with another round).
