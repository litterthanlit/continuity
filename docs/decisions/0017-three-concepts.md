# 0017 — Choose a story before building the launch

For an open brief, test three ways to explain one benefit. The director proposes
stories, builders make small motion tests, an independent reviewer challenges
the ideas, and the owner chooses or rejects them. A supplied concept, a quick
job or an edit can skip this stage. After selection, `ct direction` can still
compare two treatments of the same interaction.

## Make the comparison fair

Start with `projects/<slug>/brief.md`. Run `ct concepts <slug> --brief` to get
a template, three starting questions and the Hypher, Tempo and Kora tests.
The agent authors the concepts. The CLI packages and validates them locally.
Only the read-only brief is exposed through MCP as `concept_brief`.

When the owner explicitly requests memory, add `--memory` and optional
`--tags product,dashboard`. Apply [the memory rules](0016-creative-memory.md).
Challenge each route against the approved references in private, including
where an exception or stronger product evidence wins. Never put those notes
into a manifest, study, critic prompt or viewer.

Use [Ledgerly](../../bench/concepts/ledgerly/concepts.json) as a format example.
Fill the template's shared fields once. Include the source and uncertainty of
claims. Each idea needs its own opening, mechanism, turn and risk. Changing the
colour, type, transition or framing alone is insufficient. A builder can test
one scene in a temporary project and use `ct render <temporary-slug> --draft`.
Make a silent copy of the test if needed.

```sh
ffmpeg -i motion.mp4 -map 0:v:0 -an -c:v libx264 -pix_fmt yuv420p -movflags +faststart decision.mp4
```

Use one folder outside production with the manifest and three lowercase MP4
filenames. Use equal test lengths of 2–8 seconds (film duration is separate),
the shared aspect, square pixels, 12–60 fps and at most 8 MiB each. Set
`posterAt` in seconds from the beginning of each test. Check the media for
private or unauthorized content. Packaging drops container tags, chapters
and supplemental H.264 metadata. Anything visible in the study or written
in the public fields can reach the viewer.

## Review and choose

1. Run `ct concepts <slug> --file <path/to/concepts.json>`. It returns paths
   to the normalized studies, posters, offline HTML and blank review template.
   Missing motion, repeated pitches and highly correlated motion can stop
   packaging. These heuristics cannot judge the originality of a paraphrase.
   A failed import leaves the active screening unchanged.
2. Send only the normalized clips, public brief and blank template to a fresh
   [concept critic](../../plugin/agents/concept-critic.md). Save the completed
   JSON separately. Run `ct concepts <slug> --review <private-review.json>`.
   Record sampled observations with `"watched": false, "sampled": true`. They
   can guide a revision. Choosing a route requires independent playback of
   all three and three `present` recommendations. The reviewer attests to
   coverage and independence. The CLI cannot prove either.
3. For a revision change the inputs, then import and review a new screening.
   A revised critique also reopens the choice. Use `ct concepts <slug>` to
   inspect coverage, routes needing work and the current decision. A
   screening has its own identity tied to the brief, any `assets/product.json`,
   manifest, normalized video and poster bytes. A copied HTML file still
   belongs to the screening that produced it. Editing the originals outside
   the snapshot requires a new import. Changing the active evidence, current
   project brief, product manifest or generated page prevents development.
4. Open the offline page locally. Save a draft for A, B, C or **Reject all**
   with a reason. Keep the download private. Only the owner runs
   `ct concepts <slug> --choice <path/to/continuity-concept.json>`. Check the
   screening, route and reason before typing the random challenge in a
   private terminal. The prompt records a deliberate action. It cannot
   authenticate whoever controls the terminal. MCP and pipes cannot confirm.
5. For an explicitly unattended run, the director may instead use
   `ct concepts <slug> --unattended <private-agent-choice.json>` with
   `{"version":1,"digest":"<screening digest>","choice":"<route id or none>","reason":"<why>"}`.
   This records an agent pick. It cannot replace an owner's decision for
   the same pitches. A rejection stops development.
6. Run `ct concepts <slug> --develop <fresh-slug>` and continue under that
   new slug. Only the shared brief and the selected direction, treatment
   and rough four-beat storyboard are written. No files are overwritten.
   Inspect `ct lint <fresh-slug> --storyboard`, `ct direction <fresh-slug> --launch`
   and `ct board <fresh-slug>`. Bring over the authorized product sources
   and bind claims explicitly. Refine the layout, copy and timing before
   drawing approval-ready panels. Choosing a concept grants no board,
   campaign or release approval. The five scoring axes are unchanged.

## Keep the record private

The original project's ignored `.continuity/concepts/` holds revision folders,
reviews and the active pointer. Each accepted choice appends a `concept`
entry with its exact reason and reviewer record ID to
[`decisions.jsonl`](0013-creative-record.md). Only confirmed owner reasons
can become evidence for a new memory proposal. Reuse still needs separate
confirmation. A new production slug inherits no brand link or preferences.
Back up local records privately before clearing a temporary machine.
Never publish downloaded drafts, review files or the private store.
