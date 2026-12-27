---
description: Final render of a Continuity project with QC, motion analysis and report.
argument-hint: <project-slug> [--format mp4|webm|mov|gif]
---

Deliver the final cut of: $ARGUMENTS

1. `npx ct check <slug> --deep` — must be 0 errors (stop and report if not). `--deep`
   adds HyperFrames' verification of the generated motion assertions (slower).
2. `npx ct render <slug>` (pass through `--format` if given). Render QC must be clean.
3. For MP4 run `npx ct review <slug>`, have the critic score final playback and run
   `npx ct release <slug>`. Report any blockers explicitly. Other formats are exports
   without MP4 release sign-off.
4. `npx ct sheet <slug>` and `npx ct report <slug>` (notes and critique stay in the Git-ignored `.continuity/review.md`).
5. Send the user the rendered file, the contact sheet and the motion chart, with
   a 3-line summary: duration/format, gate + critique status, known gaps.
