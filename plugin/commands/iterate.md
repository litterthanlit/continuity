---
description: Run one disciplined improvement round on a Continuity project — apply notes, gate, look, compare against the best, keep the winner.
argument-hint: <project-slug> [notes…]
---

Agent names: `director`, `scene-builder`, `critic` — when Continuity is installed as
a plugin they are namespaced (`continuity:director`, `continuity:scene-builder`,
`continuity:critic`); use whichever form your agent list shows.

Run one improvement round on: $ARGUMENTS

(First word = project slug; the rest are the user's notes. With no notes, use the
latest critique in `npx ct status <slug>` / the critic.)

1. `npx ct status <slug>` — note the current and best iterations.
2. Apply the notes — only what they ask, one change per issue, preserving what
   the critique said to keep. Scene-local work can go to `scene-builder`
   subagents in parallel.
3. `npx ct check <slug>` → 0 errors.
4. Look: `npx ct review <slug>`, `npx ct sheet <slug>` and `npx ct stills <slug>`; read them.
   For an isolated automatic trial on a deep-checked draft, use `npx ct critic <slug> --rounds 1`.
   Inspect the winning project and original together. Keep the original on ties. The trial has
   its own slug and iteration history. Recheck any edits brought back to the original.
5. Spawn the `critic` to score the new iteration. After it returns,
   `npx ct status <slug>` must show the review with its critique; if it is missing
   (no review, or `critique missing`), ask the critic to save it before fixing anything.
6. `npx ct compare <slug> <best> <new>`; read both packs (A|B and B|A);
   `npx ct verdict <slug> <best> <new> --winner <n|tie|neither|later> --reason "…"` (`tie` if the
   packs disagree; `--by owner` only when the user stated the choice, with their words as the reason).
   If the new one lost or tied, `npx ct restore <slug> best` and tell the user
   why the change didn't land.
7. Summarize: what changed, scores before → after, the verdict, and the next
   most valuable fix.
