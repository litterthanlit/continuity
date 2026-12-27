---
description: Run one disciplined improvement round on a Continuity project — apply notes, gate, look, compare against the best, keep the winner.
argument-hint: <project-slug> [notes…]
---

Agent names: `director`, `scene-builder`, `critic` — when Continuity is installed as
a plugin they are namespaced (`continuity:director`, `continuity:scene-builder`,
`continuity:critic`); use whichever form your agent list shows.

Run one improvement round on: $ARGUMENTS

(First word = project slug; the rest are the user's notes. With no notes, read the critique at
the `current critique:` path that `npx ct status <slug>` prints. When that line says `none`, or is
not there, have the critic review the current cut first; never work from an older critique.
The separate `latest critique:` line is history and may refer to a rejected cut.)

1. If the user gave notes, save them before touching anything, exactly as they wrote them:

```
npx ct feedback <slug> --file - <<'OWNER_WORDS'
<their words>
OWNER_WORDS
```

   Copy their words; never paraphrase, merge or correct. One call, unless they separated the
   points: then one call per point. Keep the closing `OWNER_WORDS` at the start of its line; if
   their words have that line in them, pick another closing word. Add `--scene <id>` or
   `--at <seconds>` only when they named it. Notes an agent wrote are not feedback.
   Only the agent talking with the user saves feedback; a subagent never does, even for notes
   passed on from the user.
2. `npx ct status <slug>` — note the current and best iterations.
   When the owner names something to keep, or `npx ct revise <slug>` shows
   active protections, use the protected edit workflow in the Continuity skill.
   Plan first and make all changes on the returned candidate. Compare it with
   `npx ct revise <slug> --verify <candidate>` in place of the same-project
   comparison below. A protection conflict blocks delivery. Only the owner
   can pin or unlock. Never enter their confirmation.
3. Apply the notes — only what they ask, one change per issue, preserving what
   the critique said to keep. Scene-local work can go to `scene-builder`
   subagents in parallel. You saved the notes in step 1: they save no feedback.
4. `npx ct check <slug>` → 0 errors.
5. Look: `npx ct review <slug>`, `npx ct sheet <slug>` and `npx ct stills <slug>`; read them.
   For an isolated automatic trial on a deep-checked draft, use `npx ct critic <slug> --rounds 1`.
   Inspect the winning project and original together. Keep the original on ties. The trial has
   its own slug and iteration history. Recheck any edits brought back to the original.
6. Spawn the `critic` to score the new iteration. After it returns,
   `npx ct status <slug>` must show the newest review with its critique; if it is missing
   (no review, or `critique missing`), ask the critic to save it before fixing anything.
7. `npx ct compare <slug> <best> <new>`; read both packs (A|B and B|A);
   `npx ct verdict <slug> <best> <new> --winner <n|tie|neither|later> --reason "…"` (`tie` if the
   packs disagree; `--by owner` only when the user stated the choice, with their words as the reason).
   Pass their words this way, so the shell leaves `$`, backticks and quotes as typed:

```
npx ct verdict <slug> <best> <new> --winner <n|tie|neither|later> --by owner --reason-file - <<'OWNER_WORDS'
<their words>
OWNER_WORDS
```

   Keep `OWNER_WORDS` alone on its line; if their words have that line, pick another closing word.
   If the new one lost or tied, `npx ct restore <slug> best` and tell the user
   why the change didn't land. After `neither`, restore the best (`npx ct restore <slug> best`) and
   ask the user for direction. After `later`, restore the best too (`npx ct restore <slug> best`), so
   the best cut is what stays in the project, and tell the user the choice is still open.
8. Summarize: what changed, scores before → after, the verdict, and the next
   most valuable fix.
