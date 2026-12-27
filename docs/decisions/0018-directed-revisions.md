# 0018 · Directed revisions

A request like “keep the dial turn, shorten the close-up” needs a test the
editor can run after rendering. The unit of work is one reviewed project
iteration, including its aspect and, for campaign deliveries, its exact cut.
A revision is a sibling project with independent evidence.

## What to keep

```json
{
  "version": 1,
  "locks": [
    {"scene":"set","kind":"picture","from":0,"to":90},
    {"scene":"set","kind":"timing"},
    {"scene":"mark","kind":"copy"}
  ],
  "edits": [
    {"scene":"detail","at":9.5,"frames":-30},
    {"scene":"mark","at":12,"frames":30}
  ]
}
```

- `locks` requires at least one protection. Omit the endpoints for the whole
  original shot. For picture and audio, `from` is inclusive and `to` is
  exclusive in scene-local frames. The range follows the scene when it moves.
  Include a timing lock to hold it in place. Extend the locks to adjacent
  shots to protect an overlapping join or a sound tail across the cut.
- `timing` covers the entire shot's placement, duration, beats, resolved motion
  schedule, loops and generated joins. Positions and curves can still change.
  Splits use build estimates. Protect picture for exact rendered line breaks.
- `copy` covers the scene's declared text, built labels, unbound words,
  animated phrases and counter endpoints. Text baked into a bitmap or drawn
  on a canvas needs picture protection. A shot with no detectable copy fails
  verification for a copy lock.
- `edits` accepts a signed frame delta or a replacement map such as
  `{"scene":"mark","text":{"line":"Make time."}}` using existing copy keys.
  Optional `at` is the note's absolute time in seconds in the **original**
  film. A motion-only proposal can use an empty edits array and change scene
  code in the candidate. Keep the owner's original words in `ct feedback`.

## Planning and consent

`ct revise <slug> --plan <file|->` and MCP `revision_plan` take a structured
request. The agent translates the note, previews the plan and explains the
tradeoff. Planning returns the frame budget, protected ranges, affected shots,
neighboring joins and cues. A master lists related campaign cuts that use the
affected shots. A cut stays independent. No variant is automatically updated.

The runtime stays fixed. If a change would break the budget, the planner tests
compensating edits through the same checks and suggests up to three. Music-grid
retiming that requires new beat resolution needs a separately authored plan.
A clean plan still needs a rendered comparison.

Request locks are proposals. To require protections in subsequent revisions,
the owner runs `ct revise <slug> --pin <file>` with `edits: []` in a private
terminal after checking the exact render. An optional `--board <digest>`
requires current look, panel and animatic approvals. For a campaign delivery,
the original master must still produce exactly the same variant fingerprint,
duration and aspect. A changed decision invalidates the reference. Only decision
identities travel into the pin. The candidate inherits no approval.

The next request includes the active locks automatically. The owner can withdraw
the pin with `ct revise <slug> --unlock <full-pin-id>`. Both actions use the
existing interactive challenge and refuse machine calls. This protects against
unattended changes. Local terminal access cannot authenticate a person or
prevent someone with write access from replacing local files. The mechanism
applies inside the revision workflow. It does not prevent direct source edits.

## Isolation and verification

1. Run `ct check`, `ct render` and `ct review` for the original. Use
   `ct revise <original> --create <file|->`. The candidate gets a new slug,
   a planned storyboard, the standard scene, library and asset directories,
   theme, sound sheet, brief, treatment and direction. Keep project dependencies
   inside those directories. Old reviews, notes, brand links, board decisions
   and campaign manifests stay behind. Run `ct init` to refresh ignore rules in
   older Git workspaces.
2. Refine the candidate. If the storyboard changes outside the request, start
   again with a revised plan. Run check, render and review on the candidate
   with matching render quality. The normal campaign and release requirements
   still apply to every delivery.
3. Run `ct revise <original> --verify <candidate>`. It reopens each iteration's
   archived MP4, source and engine hash, editorial hash and review digest.
   Both encodes must have the planned presentation timestamps, frame count
   and dimensions. Rebuild both compositions in temporary directories.
   Recheck identities and history before publishing the comparison.
4. Open the returned offline page. Play both orders, listen to each mix,
   step through both joins, then review the whole film. A mismatch returns
   exit 1 and a comparison when measurement was possible. Missing or stale
   inputs block verification. An existing pass becomes stale if the reviewed
   evidence or saved page changes.
5. `ct revise <original>` lists the pin and active candidates. To withdraw one,
   `ct revise <original> --undo <candidate>` verifies the original bytes and
   records the withdrawal. Both projects remain intact. Picking, critiquing
   and signing off a candidate are separate decisions.

## Measurement limits

- Every protected frame is recomposed at delivery resolution in one Chromium
  process. Compare exact decoded RGBA bytes via SHA-256 after a fresh paint.
  The viewer reports the browser version. This is a reconstruction with the
  current renderer, so keep the toolchain pinned across renders.
- Compare decoded YUV420p planes frame by frame. Each plane's RMS difference
  must stay at or below 2 levels on a 0–255 scale. Compression can differ when
  nearby scenes change. This aggregate tolerance can miss tiny encode-only
  defects. The composed picture check has zero tolerance.
- Compare the final mix in float PCM, preserving rate and channel layout.
  Maximum absolute difference per sample is 1/32768 of full scale. Tails and
  ducking inside the interval count. Codec changes can require a new review.
- The offline page embeds both films, limited to 128 MiB each. Treat it as
  private media. The per-project `.continuity/revisions.jsonl` log contains
  request copy and a chain of local decisions. Keep it with the original
  workspace. A local chain is neither remote backup nor proof of authorship.

See the [Tempo exercise](../../bench/revisions/README.md).
