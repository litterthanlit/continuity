# 0015 · Review a specific board and rough cut

## Evidence

A readable storyboard may exist before the first scene module. A valid planning decision therefore needs its own evidence chain. Production iterations, film scores and approvals are unchanged. Existing projects can continue without planning decisions.

The board folder name is a short lookup key. Its manifest also binds the full input identity, including the project and engine identities from `sourceHash`, editorial hashes, the planning folder, drawing version, aspect and cut. A separate digest covers that manifest, the source snapshot, HTML, sheet and referenced frames. Reloading a successful drawing verifies and reuses it. If it is damaged, move the damaged folder aside and regenerate the board. A regenerated picture with different bytes requires review. Earlier snapshots can be opened by digest even if their scenes have since disappeared. Snapshots from before this change have no review digest and need a fresh `ct board`.

The animatic uses the same resolved frame boundaries, including overlapping shots. It plays available scene code and interpolates planned layers for the rest. An explicit missing picture still consumes its allotted frames. The offline player and MP4 share a manifest with the board digest, frame rate, joins and cues. A content digest binds all three files. A separate pointer selects the latest successful animatic for that board. Old animatics remain addressable. This preview is silent and approximate. It cannot certify sound, final motion, delivery or release.

## Decisions

An independent reviewer submits a written critique tied to the exact board digest. A new review supersedes the older recommendation while retaining the written history. The reviewer declares independence and confirms inspection. The CLI can check completeness, references and structural blockers. It cannot establish that the reviewer really looked or judge the quality of their taste.

Only an interactive terminal can record an operator decision. A fresh challenge binds the choice to the previewed targets. The decision log is locked and checked again after the prompt. Concurrent changes abort the write. A damaged history fails closed. Undo appends another entry. A terminal is a trust boundary chosen by the operator. Software with access to the terminal or write access to private files can impersonate the operator. For stronger separation keep the approval terminal and private storage outside agent control.

Look uses the first panel as a style reference. Each composition binds the pictured revision, scene intent and style, separately per cut and shape. Timing binds the complete board and animatic. Changing duration, overlap, cue placement or order requires timing review even when the pictured composition survives. A new board needs its own critique. The optional `board-review --require` checks the selected scope at handoff. Agents carry the approved snapshot into production and continue to run the ordinary film gate.

## Privacy and portability

The private critique and decision logs are local by default. `CT_BOARD_REVIEW_DIR` selects an existing directory outside the workspace. Dedicate one directory to one workspace since projects are identified there by slug. Git-tracked records are refused. Reuse the same directory for reading and writing, and back it up separately. This feature does not create cloud storage.

Feedback remains in the project’s private decisions log, including a board digest and optional panel revision or an animatic digest. An old comment never attaches to today's production iteration. MCP planning results, HTML and media contain no private reasons, feedback text or critic prose. Recovery across machines requires both private records and the corresponding `.continuity/boards` and `.continuity/animatics` directories, plus project sources.
