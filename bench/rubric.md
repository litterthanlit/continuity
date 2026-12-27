# Continuity bench — rubric

The bench measures **the harness**, not one video: run every brief through
`/make-video` headlessly, then compare runs across harness versions.

## Per video (recorded by the run)
| Metric | Source | Good |
|---|---|---|
| Gate | `ct check` on the final iteration | 0 errors |
| Warnings | same | ≤ 3, each justified |
| Critique | `ct score` (intent, composition, typography, temporal, craft; 1–5) | every axis ≥ 4 |
| Render QC | `ct render` | clean |
| Motion | `ct motion` | 0 dead zones, 0 jolts, active share 55–85% |
| Iterations | `ct status` | ≤ 4 to ship |
| Wall time / cost | headless run JSON | trending down |

## Three-brief direction study

Run `pnpm bench study` from this repository with the local rendering dependencies.
It renders six cuts or reuses the current checked encodes. The originals stay
in their own projects. Each alternate gets a separate ignored project under
`projects/bench-*`. A changed input gets a new identity. The two treatments
share the scene code, timing, copy, aspect, illustration and audio. Only their
direction profiles and the written reason for each choice differ.

| Brief | Creative question | What to check after playback |
|---|---|---|
| [Hush](../projects/hush/treatment.md) | Can a physical control communicate silence? | Which state did the microphone end in? Did it read on mute? |
| [Voie](../projects/voie/treatment.md) | Can type carry a last-minute change on a vertical screen? | Which train did you see, and where would you go? |
| [Tinta](../projects/tinta/treatment.md) | Can a software interaction turn into a memorable mark? | Where did the five colours come from? |

Show only the first HTML file to a fresh viewer. Ask for unaided recall after A
before B. Leave the questions in this table until after that first impression.
Match time is useful on replay. The viewer can record A, B, tie or neither with
a timestamp and a reason. The page has no network dependencies and keeps edits
in memory until the viewer exports a private JSON file. Closing the tab loses
unsaved notes. Saving that file never records a verdict.

1. Keep the printed comparison ID and the private `out/judge-keys` directory.
2. Use `pnpm bench screen <cmp> --pass 2` for the reverse pass, ideally in a
   later session. Each page contains only one order, with the original video
   and audio streams. Keep exports outside Git. Use the private intake below
   for exported answers, or `bench judge` for a choice given directly.
3. Use `pnpm bench tally <cmp>` for progress. Revealing publishes the choices to
   the results folder and closes voting. Wait until judging is complete.

This study compares authored alternatives on one harness using the self-pair
path. It cannot establish a change in model performance. There is no agent cost
or approval rate to infer. Failed builds stop packing, and their iteration
evidence stays local. A presentation recommendation, a human preference and
release sign-off are separate decisions. For a cross-version experiment use
unseen briefs and independently produced runs below.

The [first local study](results/study-20261227111030581.json) passed the
deep frame checks on all six renders, with no warnings across 2,160 frames.
Audio streams matched within each pair. The motion check found no jolts.
Both Voie cuts hold the end card for about two seconds. One Tinta cut had
54% active frames, just below the 55% guideline. Keep those observations
separate from the viewer's choice. Judging and release approval remain open.

### Record a viewer's exported choice

Use the original JSON from **Save my notes** on the machine holding the
comparison and private key. The first command checks the comparison, every
pair and both video files for the saved pass. It prints only which pairs have
a choice ready, which remain unanswered and which have already been recorded.

```bash
pnpm bench intake <cmp> --file <path>
pnpm bench intake <cmp> --file <path> --pair p1
```

Run the second command in a private terminal. Check the pass, pair, choice,
recall and reason against what the viewer gave you. Type the displayed
confirmation only for their intended vote. A confirmed pick is final for
that pair and pass. Repeat for each desired pair. Changing the export, key
or video during confirmation cancels the save.

The viewer's exact recall and reason stay in `out/judge-notes/<cmp>.jsonl`.
The terminal checks operator intent only. It cannot authenticate the viewer.
Keep the original export private. A vote never authorizes reuse as a creative
preference and never approves a film for release.

## Across harness versions (blind pairs)

A person decides. `pnpm bench compare <runA> <runB>` pairs the two runs' videos by brief and
trial and packs each pair twice, `out/judge/<cmp>/<pair>/pass-1|2/{A,B}.mp4`, the second pass
reversed. Metadata is stripped, so nothing in a pack names a run. Show the judge one pass and
the brief; keep `out/judge-keys/` to yourself. Record each pick, then reveal:

```
pnpm bench judge <cmp> <pair> --pass 1 --pick A|B|tie|neither [--note "…"]
pnpm bench tally <cmp>            # progress only: "n of m pairs judged"
pnpm bench tally <cmp> --reveal   # the result, once
```

A pick is final. Two passes that disagree make the pair a tie. Until the reveal, picks live only
in `out/judge-keys/<cmp>/picks/` (one file per pair and pass), so nothing shared or committed says
who is winning.
`--reveal` is refused until every pair with both videos has a pick. It then writes
`bench/results/<cmp>.picks.jsonl` (commit it with the comparison), prints which run is which and
closes the comparison: no further pick is taken, and `tally` prints the same result from that
file alone. Do any second passes before revealing.

Notes stay in `out/judge-notes/<cmp>.jsonl`, outside the packs and `bench/results`, because the
repository is public. `out/judge/<cmp>/` holds only videos.

### Four steps
1. **Same against same.** `pnpm bench run --repeat 2`, then `compare <run> --self` pairs trial 1
   with 2 and 3 with 4 of each brief. It shows how much two videos of one harness differ, and how
   often the judge prefers one anyway. It never decides anything. (`compare <run> <run>` is
   refused.)
2. **Four briefs, as a process check.** Run and judge four pairs to find broken runs and unclear
   questions. It proves nothing: two identical systems win three of four 31% of the time.
3. **Ten pairs, to decide.** A side is better only with at least 10 judged pairs of which it wins
   at least 8, with luck no higher than 8 wins to 2 has (5.5%), however many pairs were judged.
   Anything else is `not proven`, and the older harness stays.
4. **Read the numbers.** `briefs` counts every pair, failed runs included. `judged` is the pairs
   with a pick. A missing video is listed on its own line and is never a win for the other side.
   `tie` and `neither` are judged and nobody's win. `luck` is the one-sided sign test on the
   leading side's wins and losses: how often identical systems would give a side named in
   advance that lead (either side leading is about twice as likely). Two runs of one revision
   are recognised as the same only when both record a model (`--model`); otherwise use `--self`.

### Reported apart
Quality (critique scores and picks), technical results (gate, render QC, motion, time, cost)
and originality are separate findings. None stands in for another: a change that wins the picks
but regresses the gate is not an improvement.

## Axis anchors (from the critique skill)
- **Intent** — the brief's one message lands in the first 2s; CTA unmistakable.
- **Composition** — one focal point per frame, ≥ 2.5× type contrast, generous negative space, consistent alignment, one accent.
- **Typography** — format-appropriate sizes, tight display tracking, meaningful breaks, legible holds.
- **Temporal** — everything eases and settles, lead → follow, varied rhythm, holds match reading.
- **Craft** — consistent physics and transitions, ambient life, polish, no glitches.

## Repeating and comparing runs

Use `pnpm bench run --repeat 3` for three trials per brief. Each trial has a distinct
project. Summary separates agent process completion, technical checks, reviewed scores and
actual release approval. A sampled review can pass the creative rubric while playback
approval remains pending. Earlier results with missing evidence stay unverified. Cost
per approval includes failed attempts.

A measured run uses project settings only (`--setting-sources project`), no MCP servers
(`--strict-mcp-config`) and auto memory off, so the runner's own settings, plugins, servers or
memory cannot tilt it. It also ignores the person's own settings for signing in: sign-in that
relies on `apiKeyHelper` in user settings needs an environment variable or a project setting
instead. This has not been tried with a paid run. Results record `claudeVersion` and `isolated`. Keep the rendered files available locally until the comparison is judged.
