# Implementation plans

Written by the `improve` audit on 2026-12-24 against `0085ceb`. Numbers continue from plans 001–012
(merged in November, PRs 11–22). Each executor: read the plan fully, honour its STOP conditions.

## Execution order and status

| Plan | Title | Priority | Effort | Depends on | Status |
|---|---|---|---|---|---|
| [013](013-gate-fails-closed.md) | `ct check` never passes an audit that did not run | P1 | S | — | DONE (PR 30) |
| [014](014-stop-gate-covers-committed-work.md) | Committing work does not skip the Stop gate | P1 | M | — | IN REVIEW (PR 32) |
| [015](015-restore-brings-back-every-source.md) | `ct restore` brings back every hashed source file | P1 | S | — | DONE (PR 31) |
| [016](016-mistyped-input-is-an-error.md) | Mistyped input is an error, not a silent default | P1 | M | 013–015 | IN REVIEW (PR 33) |
| [017](017-ready-to-release-0-2-0.md) | 0.2.0 is ready to release; version mismatch is announced | P1 | S | 014 | IN REVIEW (PR 34, merge last, right before releasing) |
| [018](018-private-words-stay-local.md) | Private words stay out of the shared report | P1 | S | — | TODO |
| [019](019-a-score-never-destroys-a-review.md) | A new score never destroys an old review | P1 | M | 018 | TODO |
| [020](020-the-whole-critique-is-saved.md) | The critic's full critique is saved | P1 | S | 019 | TODO |
| [021](021-a-decision-says-who-chose.md) | A decision says who chose, and can be a tie | P1 | M | 020 | TODO |
| [022](022-feedback-word-for-word.md) | Your feedback is kept word for word | P1 | S | 021, 024 | TODO |
| [023](023-blind-picks-are-counted.md) | Blind picks are stored and counted honestly | P1 | M | — | TODO |
| [024](024-how-alike-are-two-films.md) | See how alike two films are | P1 | M | — | TODO |
| [028](028-the-board-file.md) | A board file says where everything sits, and one function reads it | P1 | M | 018–022 merged | TODO |
| [029](029-boards-you-can-look-at.md) | `ct board` draws the storyboard before any scene is built | P1 | M | 028 | TODO |

Status: TODO, IN PROGRESS, DONE, BLOCKED (reason), REJECTED (reason).

## Dependency notes

- 013, 014 and 015 touch separate files and can run in parallel.
- 016 declares every command's flags, including `gate-status --since` from 014, and edits files 013–015 change.
- 017 extends the hook tests 014 creates. It can run beside 016.

- 018–024 are the studio programme's first two phases. They merge into `claude/studio`, not `main`, so
  unfinished features do not reach plugin users. 018 → 019 → 020 → 021 → 022 is one stack; 023 and 024 run beside it.
- 028 → 029 start pre-production. They need nothing from 025–027, and also merge into `claude/studio`.
- 025–027 and 030 onward are outlined, not written. The reliability lane numbers its plans from 060.

## Found, not yet planned

- The source hash leaves out `src/spec` and files imported from outside the project, so old gates stay valid.
- The determinism lint misses `Math.random` passed as a function, `crypto.randomUUID()` and computed `animate-*` classes.
- The claim scan misses "10,000+ customers", "500+ teams", "2M+ downloads".
- A portal through an element that `zoomTo` just framed opens in the wrong place; a match pair with its own entrance blinks out at the cut.
- Five golden frames would pass if blank; Kora and the WebGL film are in no test; no test completes a successful `ct release`.
- `hyperframes-ref` tells agents to post feedback to a public channel; two gate hints are wrong; fresh 9:16 projects start with 2 warnings.
- The campaign's 4:5 safe area is looser than the gate's.
- Unknown stage backgrounds, 0.1.0 theme color names and 0.1.0 color classes are ignored without an error.
- A rejected `ct critic` trial leaves a `<project>-trial-…` folder that the Stop hook then blocks on.
- Two full `ct` commands on one project can still collide on `build/<project>` (now a visible error).
- Scene sheets overwrite `sheet.png`; cancelled MCP checks leave Chrome running; snapshots copy all assets and are never pruned.

## Considered and rejected

- Splitting `buildProject` and `lintTimeline`: large but well tested; extract when next touched.
- An urgent dependency bump for the MCP SDK advisories: they concern HTTP transport, and `ct mcp` uses stdio only.
