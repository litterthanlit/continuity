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

Status: TODO, IN PROGRESS, DONE, BLOCKED (reason), REJECTED (reason).

## Dependency notes

- 013, 014 and 015 touch separate files and can run in parallel.
- 016 declares every command's flags, including `gate-status --since` from 014, and edits files 013–015 change.
- 017 extends the hook tests 014 creates. It can run beside 016.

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
