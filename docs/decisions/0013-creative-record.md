# 0013 — The creative record

**Status:** accepted · 2026-12-25

## Context

`ct verdict` had to name a winner, took an empty reason, and never said who chose. It rewrote
`state.json` outside the lock. Later work will read these records to learn what the owner likes,
so a wrong or unattributed one is worse than none: an agent's pick read as the owner's would teach
the agent its own taste back.

## Decisions

- **Local.** Decisions live in `projects/<p>/.continuity/decisions.jsonl`, which Git ignores. The
  shared report lists who chose what (`#1 vs #2 → tie (owner)`); the reasons stay in `review.md`.
- **Append-only.** One JSON object per line, never rewritten. A changed mind is a new line. A line
  cut short by a crash is reported and skipped, and the next append starts a new one.
- **The owner's exact words.** A reason is stored as typed. Without one the caller says so
  (`--no-reason`, stored as `null`), so an absent reason is never filled in or guessed.
- **Ties count.** `tie`, `neither` and `later` are outcomes, not failures to decide. Only a named
  winner can become the best iteration, under the same bar as before.
- **`by` defaults to `agent`.** `by: owner` means an agent reported that the owner chose this. It is
  not proof: nothing here authenticates a person. Agents are told to use it only for a choice the
  user stated, with the user's words as the reason.
- **No lesson is inferred.** This records what was decided. Turning decisions into preferences is a
  separate choice, to be made where the owner can see it.
- **Reviews and decisions stay separate.** A review (`reviews/`, per iteration) is a critique of one
  cut. A decision is a choice between two. Neither rewrites the other.
- **Old state is read, not migrated.** Verdicts in `state.json` are listed first, with
  `by: unknown` and ids `v1`, `v2`…. The shared history prints them as it did, with no one named.

## Consequences

- `status` and `report` read both places. A tool that reads only `state.verdicts` sees no new
  decision.
- An agent can still lie about `by`. The record narrows the mistake that happens by accident.
