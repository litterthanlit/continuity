# Continuity

**An open-source harness that lets AI agents make state-of-the-art motion design — as code — and check their own work.**

Agents already write good code. What they make as *motion* is usually not good:
linear easing, everything moving at once, nothing settling, text colliding
mid-move, dead holds, frames nobody composed. And they can't see any of it.

Continuity gives coding agents (Claude Code first) three things:

1. **A motion vocabulary with taste built in** — one house language,
   [litt](docs/decisions/0006-litt-house-language.md) (technical precision, lit
   from above): tokens (litt's motion tiers, springs, staggers, read time),
   presets, transitions and a video-scale UI kit, gated by lint.
   Every animation is declared as **data**, so it can be rendered, linted and
   critiqued from the same source.
2. **Eyes** — stills, timecoded contact sheets, onion-skin motion strips, a
   motion-energy chart of the render, and a gate that audits layout, contrast,
   safe areas, type size, clipping, collisions-in-motion, easing, settle, read
   time and dead air — every finding keyed to an element id and a time.
3. **A studio process** — a director plans the storyboard, scene-builders work
   in parallel, a critic scores each cut on five axes, and only measured
   improvements are kept.

Everything in the render path is OSI-licensed (Apache-2.0 engine, OFL fonts).
No GSAP, no network at render time, byte-identical frames across worker counts.

| | |
|---|---|
| ![example-launch contact sheet](docs/example-launch.png) | **example-launch** — 32.5s 16:9 launch film (975 frames at 30 fps) for Continuity itself, in litt: left-aligned statements ranked by ink, the product's own artifacts as video-scale UI, one expressive moment per scene, carries, a match cut and a portal into the one centred end card. The chart and scorecard use saved data from earlier cuts. |
| ![example-type contact sheet](projects/example-type/.continuity/sheet.png) | **example-type** — 14.3s 9:16 kinetic type in litt: one left edge for every line, emphasis by ink, hard cuts and one dip. Gate 0/0/0. |

## Install

In the repo where you want to make videos (Node ≥ 22, ffmpeg, a headless Chrome):

```bash
npm i -D @litterthanlit/continuity     # the ct CLI + engine (pnpm/yarn/bun work too)
npx ct init                            # config, projects/, .gitignore + CLAUDE.md blocks, permissions
```

Then, in Claude Code, add the agent layer (skills, director / concept-critic / board-critic / scene-builder / critic
agents, commands and gate hooks):

```
/plugin marketplace add litterthanlit/continuity
/plugin install continuity@continuity
/continuity:make-video A 20s launch video for …
```

`/continuity:setup` does the npm + `ct init` steps for you. `npx ct doctor` tells
you what's missing (no headless Chrome → `npx playwright install chromium-headless-shell`
or set `CT_BROWSER_PATH`).

### Docker

No local Chrome or ffmpeg? The image carries the whole toolchain — Node 22, a pinned
headless Chrome (the build the golden frames are made with), ffmpeg, fonts — so a
laptop, CI and a render box produce the same frames (amd64 + arm64):

```bash
docker run --rm -v "$PWD:/work" ghcr.io/litterthanlit/continuity check my-video
docker run --rm -v "$PWD:/work" ghcr.io/litterthanlit/continuity render my-video
```

The entrypoint is `ct`; the mounted repo is the work root. It runs as uid 1000 — on a
Linux host with another uid, add `--user "$(id -u):$(id -g)"` so outputs stay yours.
Pin a version tag (`:0.2.0`) matching your devDependency. As an MCP server:
`"command": "docker", "args": ["run", "-i", "--rm", "-v", "/abs/repo:/work", "ghcr.io/litterthanlit/continuity", "mcp"]`.

For CI in a repo that installs the package itself, use the toolchain image (no `ct`
inside, corepack-enabled pnpm, root by default for Actions):

```yaml
jobs:
  video:
    runs-on: ubuntu-latest
    container: ghcr.io/litterthanlit/continuity:0.2.0-toolchain
    steps:
      - uses: actions/checkout@v4
      - run: npm ci && npx ct check my-video && npx ct render my-video
```

Build locally with `docker build -t continuity .` (`--target toolchain` for the other one).

## Art direction and encoded review

### Try the three-brief screening

Run `pnpm bench study` from the checkout to render two 12-second treatments
each for [Hush](projects/hush/brief.md), [Voie](projects/voie/brief.md)
and [Tinta](projects/tinta/brief.md). The six cuts use the included assets
and local renderer. No model calls are needed. Open the printed HTML file
in a browser to watch a blind pass, compare the same second and save notes.

The [study protocol](bench/rubric.md#three-brief-direction-study) explains
the controls, the reverse pass and how to keep the viewer's decisions private.
Use `pnpm bench intake <cmp> --file <path>` to check a viewer's saved JSON.
Add `--pair p1` to review and confirm just that vote in a terminal.
A vote never grants permission to reuse a preference.

### Bring one lesson into the next launch

Creative memory is optional. Feedback stays with the film. A proposal is
private and inactive until the owner reviews the wording and scope in a
terminal. The director sees at most three confirmed references when asked.

Here is an example for two existing Ledgerly projects. Substitute the actual
project slugs, decision ID and proposal ID. Only the owner runs the link
and approval steps.

```bash
npx ct memory link runway --brand ledgerly
npx ct memory propose runway                  # list eligible evidence IDs
npx ct memory propose runway --from d1 --scope brand --tags dashboard \
  --statement "Keep the affected metric in view while the control moves."
npx ct memory show runway
npx ct memory approve runway <proposal-id>
npx ct memory link cash-flow --brand ledgerly
npx ct direction cash-flow --launch --memory --tags dashboard
```

In the cash-flow shot, pin the projected balance next to the payment date
as it moves. Keep the shot decision in the treatment and the original words
private. Use `--scope personal` only for an anonymized lesson appropriate
across clients. Omit `--memory` to plan as usual. Set `CT_MEMORY=off` to
disable both recall and changes.

See [creative memory](docs/decisions/0016-creative-memory.md) for private
storage, confirmation, revocation and moving a preference between machines.

### Browse the motion library

```sh
npx ct library --browse
npx ct library --tags confirmation,ui
npx ct concepts runway --brief --library control,tracking
npx ct direction runway --launch --library numbers,pacing
```

Open the printed HTML file to play six timed studies offline. Watch how
Tempo's camera follows the dial, listen for the four peaks in Kora's recording
and compare two framings of the same Passage reminder. One loses the target
at the right edge. Each study includes a reproduction exercise, a failure case,
its source, reviewer and usage rights.

The director can request up to three matching citations. Skip a reference
when the brief calls for something else. `CT_LIBRARY=off` disables the library
for blind work. Memory has its own switch. With MCP, use `library_select`
or pass a `library` array of tags to `concept_brief` or `direction` with
`launch: true`.

To propose a comparison from a reviewed film, start with `ct library --template`.
The owner reviews the timing study alongside the render before deciding
who may reuse the lesson. See the [curation workflow](docs/decisions/0019-motion-library.md)
and the [Noctra and Papira comparison](bench/library/transfer/README.md).

### Screen three ideas before making a launch

The [Ledgerly example](bench/concepts/ledgerly/concepts.json) asks one question.
What happens to runway if we hire later? Try the live control, a rewind
from the projected gain and two competing forecasts. Each test takes five
seconds. From the checkout with FFmpeg and FFprobe installed, use a fresh slug.

```bash
mkdir projects/ledgerly-ideas
cp bench/concepts/ledgerly/brief.md projects/ledgerly-ideas/brief.md
pnpm ct concepts ledgerly-ideas --brief
pnpm ct concepts ledgerly-ideas --file bench/concepts/ledgerly/concepts.json
```

Open the printed `page` locally. Play together, scrub or focus on A, B or C.
Save a draft with a reason, including a rejection of all three. No vote leaves
the browser. For a new brief, the director and builders author the three
stories and clips using the template from `--brief`. Add `--memory --tags dashboard`
only when the owner asks for private references.

An independent reviewer watches the studies and fills a copy of the printed
template. The owner confirms their own downloaded draft in a terminal.
A selected route can then seed a fresh editable project.

```bash
pnpm ct concepts ledgerly-ideas --review /private/review.json
pnpm ct concepts ledgerly-ideas --choice /private/continuity-concept.json
pnpm ct concepts ledgerly-ideas --develop ledgerly-film
pnpm ct lint ledgerly-film --storyboard
pnpm ct board ledgerly-film
```

The [screening protocol](docs/decisions/0017-three-concepts.md) covers
sampled reviews, revisions, agent picks and evidence storage. A supplied
concept or small revision can go directly to the board. The two-treatment
`ct direction` pilot still tests how to film the chosen idea.

### Direct a product launch

Three [reference films](plugin/skills/product-launch/SKILL.md) set the creative standard.
Follow a detail across tools in Hypher, prove cause and effect in one turn like
[Tempo](projects/tempo/treatment.md), and check that sound adds meaning to an
action that already reads muted like [Kora](projects/kora/treatment.md).

On a new launch mark four beats with `"launch": "hook"`, `"action"`, `"result"`
and `"payoff"` respectively. Run `ct direction <slug> --launch` before coding
to see planned film times and challenge the opening. The [critic](plugin/skills/critique/SKILL.md)
checks what viewers actually see. `ct review` extracts the frame before, at
and after each predicted moment from the encoded video. A revise recommendation or missing launch
evidence holds promotion and release even with high scores. Unmarked cuts keep
the existing workflow.

Try the [17.5-second Passage comparison cut](projects/passage-night/treatment.md).
It keeps the same fictional flyover and invitation as the 30-second case
study below. Look for the first readable confirmation at 4.45 seconds and
follow the light from the preview into the sky. Both projects are independent.

The [render report and contact sheet](projects/passage-night/.continuity/report.md)
record two stillness warnings. Check the moving light against the fixed skyline.
In the 1080p encode its center moves from x=949 at frame 686 to x=640 at frame
804, where it becomes the mark. The whole-frame detector misses that small subject.

```sh
pnpm -s ct direction passage-night --launch
pnpm -s ct board passage-night
pnpm -s ct check passage-night --deep
pnpm -s ct render passage-night --workers 2
pnpm -s ct review passage-night
pnpm -s ct critic passage-night
```

### Engineering case study · Passage · Wave back

![A light over the hills, the station, the app, a local pass, a reminder, the skyline, the view from orbit and the end card](docs/passage-study.jpg)

[Passage](projects/passage/treatment.md) is a 30-second launch for a fictional
skywatching app. Follow one point of light from an illustrated night sky through
the product and back into orbit. The checkout includes 25 storyboard drawings,
two pilot treatments, eight editable scenes, an original score and a time-lapse made from
[150 photographs taken aboard the station](projects/passage/assets/CREDITS.md).

Replay the drawings and compare the dial treatments before rendering the film.

```sh
pnpm -s ct animatic passage --drawn
pnpm -s ct direction passage --scene orbit --a material --b cinematic --at 1.5
pnpm -s ct check passage --deep
pnpm -s ct render passage --resolution 4k --workers 2
pnpm -s ct review passage --at 9.98,15.98,17.05,18.42,26.9
```

Use the digest printed by the first command with
`pnpm -s ct board-compare passage --animatic <digest>`. Open the resulting HTML
file and choose **Compare**. Step from frame 599 to 600 to see the logo become
the dial. At frame 1023 the button switches from “Remind me” to “Reminder set”.
See the [render report](projects/passage/.continuity/report.md) for measured
results and remaining review steps.

### Industrial study · Tempo T–01

![Tempo dial, display, body and closing lockup](docs/tempo-study.jpg)

[Tempo](projects/tempo/treatment.md) is a fictional desk timer. Its eleven-second study
follows one movement from the dial to the countdown. The model, animated instrument,
original sound and timing tests live in the checkout. See the [industrial direction
guide](plugin/skills/industrial/SKILL.md) for the construction and critique criteria.
This is a candidate for review. The house kit and the default project template stay litt.

Try the two authored camera paths from the repository root.

```sh
npx ct direction tempo --scene run --a material --b enterprise
```

Open both clips under `projects/tempo/.continuity/pilots/run/` before choosing.
The comparison checks all captured frames for exact matches, samples text and UI
bounds halfway through and at the end, and compares authored motion tracks.
The JSON report flags changes in compiled copy and warns about superficial variations.
It cannot read embedded graphics or hear audio. A track change outside the sampled
window can still register. Judge the interaction in the clips and use the final encode
for sign-off. The profile names select branches in scene code.

### Review workflow

Test a real scene before committing to the full edit.

```bash
npx ct direction
npx ct direction example-launch --scene check --a cinematic --b enterprise --at 2.65
npx ct check example-launch
npx ct review example-launch
```

The two pilots compare a close-up of the repair with the full interface. The review command
makes a draft when needed, extracts numbered frames around cuts and motion alerts, measures
audio, and builds a local player with mobile and frame-step controls. Add `--at 15.9,16.7,17.1` to see adjacent frames at specific times. Follow the
[agent guide](plugin/skills/continuity/SKILL.md#choose-a-direction-before-building-the-full-cut)
for direction.json, cue sheets and scoring. Existing projects work without either JSON file.

On the motion chart, green marks sustained movement in a small area, such as a
pointer crossing a still interface. The white curve shows average change across
the whole frame. Inspect both alongside the encode. Motion can be deliberate
even where the average barely rises.

For local MP4 sign-off run `ct check <slug> --deep`, `ct render <slug>`, then `ct review <slug>`.
Inspect the final encode and pass `--playback full` to `ct score` after normal and muted mobile
playback. Use `muted` for silent playback or `sampled` for frame inspection alone.
`ct release <slug>` verifies the final MP4, declared claims, gate, QC, playback record and five
scores. It accepts a documented warning rationale via `--justify`. Playback is self-reported.
Sampled review alone cannot approve release. Nothing is published. `ct report` summarizes
the current iteration, keeping earlier winners separate.

### Keep the dial turn, shorten the close-up

A director can translate a timecoded note into a [revision request](bench/revisions/tempo.json).
On Tempo's 15-second landscape cut, the close-up loses 30 frames and the wordmark
gets the second back. The turn must look, sound and land exactly as before.
The closing copy stays fixed while its motion can change.

```sh
pnpm ct revise "$original" --plan bench/revisions/tempo.json
pnpm ct revise "$original" --create bench/revisions/tempo.json
# Use the returned candidate slug. Keep the original render quality.
pnpm ct check "$candidate"
pnpm ct render "$candidate"
pnpm ct review "$candidate"
pnpm ct revise "$original" --verify "$candidate"
pnpm ct revise "$original"                     # current comparisons
pnpm ct revise "$original" --undo "$candidate" # withdraw, keep both projects
```

Planning also works through MCP `revision_plan`. Creation requires an original
with current check, render and review evidence. The offline comparison lets you
swap sides, listen to either cut and jump to a changed join or failed frame.
To carry protections across proposals, the owner can pin a reviewed iteration
in a private terminal. Release still requires its own sign-off.

See the [Tempo walkthrough](bench/revisions/README.md) and
[request format, locks and measurement limits](docs/decisions/0018-directed-revisions.md).

### Product and brand evidence

Run `npx ct proof example-launch` (or MCP `product_proof`) to see the compiled text,
element IDs and sources. Add `--json` for the inventory and blocking findings.
The [launch manifest](projects/example-launch/assets/product.json) ties the check and
motion curve to [draft 904eb3ea2255](projects/example-launch/assets/motion.json).
The 4.2 score comes from [review ac4d11c301f9](https://github.com/litterthanlit/continuity/blob/f82d3c32d7842789b17d2ef9d352dc1e1bdeea1e/projects/example-launch/.continuity/report.md).
The two animated repair findings are illustrative. After a clean `ct check example-launch`, run `pnpm exec tsx scripts/launch-sheet.ts` to refresh the README format facts and sheet from the same cut.

1. From approved materials, write `projects/<slug>/assets/product.json`. Set `origin`,
   `brand` (name, theme, type and optional color tokens), and `bindings`. Bind the wordmark
   as `brand`, the CTA as `cta`, and product states, facts or explicit demos as `ui`,
   `claim` or `illustrative`. Each entry needs an element ID, exact text and a source.
   Pin reference files with optional `assets` entries containing project-relative
   `file` paths under `assets/` and their SHA-256 digests.
2. Run `ct proof <slug>`. Review the manifest against the originals before copying the
   reported SHA-256 into `direction.json` as `productSha256`. For verified direction claims,
   use the binding's element ID as `source` and match its text. A trusted CI runner can
   also set `CT_PRODUCT_SHA256` independently to catch edits to both files.
3. Recheck after edits. Drafts get warnings. Pending claims, changed evidence and missing
   bindings block release even with `--justify`. The scan checks counter endpoints, retyped
   phrases and common claim patterns such as percentages, prices and multipliers.
   It checks consistency with supplied evidence. Reviewers still need to authenticate sources,
   catch omitted facts and inspect images, canvas, embedded video and audio.

### Independent audiovisual critique

After `ct review`, run `ct critic <slug>`. The local pass decodes the current MP4, measures
programme loudness and true peak, and compares the loudest 50 ms audio window in each
shot with its largest change in picture. Those moments need not coincide. Use them as
inspection points. It collects timing and legibility warnings from the check and render.
Local measurements cannot establish what a viewer understood.

For an optional creative review, set `GEMINI_API_KEY` and explicitly pass
`--gemini <video-model-name>` on the CLI. This sends **two video proxies and the contents
of brief.md to Google per cut** and may incur charges. Use only with permission. The first
request sees a silent 390px-wide video without the brief and reports the product, action
and result. A separate request sees a 960px-wide version with any soundtrack and the
brief. It returns five scores, timestamped observations and suggested fixes. Neither
request sees the builder's notes, prior scores or preferred version. Each proxy is
limited to 12 MB. Model sampling may miss brief events. No provider is called by default
or through MCP.

To try a revision, start with a draft project and run

```bash
npx ct check demo --deep
npx ct review demo
npx ct critic demo --rounds 1
```

- The default is zero rounds. Choose 1–3 to try one bounded edit per round. Final MP4s
  are review-only. A trial copies the project into a new sibling folder and runs a deep
  check, draft render, QC and independent critique. Trials remain on disk for comparison.
- A mix outside −20 to −12 LUFS or over −1 dBTP can trigger a storyboard volume change
  towards −16 LUFS with −1.5 dBTP headroom. The original stems stay intact. On silent
  cuts without a music grid, a short reading window can add half a second, or a model
  can suggest a timing adjustment up to 0.75 seconds. No model-generated code runs.
- The loop stops on a failed check, tie, regression, or when no supported edit remains.
  It selects a candidate only if it resolves an issue or improves a score without adding
  issues or lowering any axis. Continue with the selected slug. The original is unchanged.
- See `critic.json` in the iteration folder for measurements and any model observations.
  `revisions.json` records the baseline, trials and winner. Both reference the encode
  digest and editorial inputs. These are advisory. Review playback, score and release
  separately.

### Frame-by-frame checks

Run `ct check kora --deep` before delivery, then `ct review kora`. For faster iteration use
`ct check kora --scene play --deep`. Isolated scenes cannot establish cross-scene safety.
The normal check keeps its sampled motion pass.

Deep checks seek the browser at every frame time. Each finding includes a zero-based frame
number and global time. Review includes the flagged frame and its neighbors from the encode.

- `frame-overlap` checks visible text rectangles across UI and scene boundaries. For an
  intentional pair, use `<El ct="toast" data-ct-allow-overlap="demo.window">` with the
  other element's full ID. Separate multiple IDs with spaces. Other pairs still get checked.
- `frame-clipped` flags a crop during a hold or text that never becomes fully visible
  after a partial reveal. Entrance and exit wipes may clip while revealing or hiding.
- `frame-read-time` compares visible time and the longest uninterrupted, complete hold
  against the reading budget and 0.6s hold minimum. Use separate IDs for distinct messages.
- `frame-flash` flags one- or two-frame text appearances, dropouts and brief replacements.
  Encoded motion analysis also warns about paired changes in luminance (`motion-flash`).

The browser pass estimates visible text using DOM ranges, font metrics, opacity, viewport,
overflow and simple CSS inset masks. It covers text owned by named elements outside
`data-layout-ignore`. Arbitrary masks, rotated type, opaque foreground layers and text baked
into media require visual review. Inspect warnings before justifying intentional effects.
If a previous deep check has no frame coverage record, rerun it before local release.

## Campaign edits

[Tempo](projects/tempo/campaign.json) makes twelve silent versions from one product.
The 6s cut starts on the countdown, 15s adds the dial gesture, and 30s shows pause
and resume. Each cut has landscape, portrait, square and 4:5 compositions.

```sh
npx ct campaign tempo                             # inspect scheduled frames
npx ct campaign tempo --preview                   # 12 fps silent MP4s and a comparison viewer
npx ct campaign tempo --seconds 6 --aspect 9:16 --render
```

The [campaign guide](plugin/skills/campaign/SKILL.md) covers the shot list,
responsive scene authoring and phone-size checks. Each generated project gets
its own evidence and release review. The master keeps its original soundtrack.

## How it works

```
 brief.md ─▶ director ─▶ storyboard.json ─▶ scene-builders (parallel) ─▶ scenes/*.tsx
                                                                       │
                     ┌──────────── ct build ◀──────────────────────────┘
                     ▼
     HyperFrames composition (HTML + Tailwind + vendored fonts + motion runtime)
                     │
   ┌─────── gate ────┼──────────── eyes ─────────────┐
   │ ct lint  (timeline motion lint, schema, glyphs) │ ct stills / sheet / strip
   │ ct check (HyperFrames layout + contrast,        │ ct render → ct motion
   │           Continuity probe: safe areas, type,   │
   │           clipping, collisions in motion)       │
   └─────────────────┬───────────────────────────────┘
                     ▼
        critic: 5-axis score + fixes ─▶ iterate (≤3) ─▶ compare / verdict ─▶ best
```

- **Scenes = view + motion.** A scene file exports a static view (Preact JSX →
  HTML at build time, styled with Tailwind using theme tokens) and a `motion(m)`
  function that declares tweens with presets and tokens.
- **Motion is a pure function of time.** A small runtime registers one
  HyperFrames *frame source* per scene and evaluates the timeline per frame —
  deterministic under seek-based capture.
- **Engine:** [HyperFrames](https://github.com/heygen-com/hyperframes)
  (Apache-2.0), pinned exactly. Why, and what we learned:
  [`docs/decisions/0001-engine-hyperframes.md`](docs/decisions/0001-engine-hyperframes.md).

## By hand

```bash
npx ct new my-video --aspect 9:16 --theme litt-dark
# write projects/my-video/brief.md + storyboard.json + scenes/*.tsx — or let an agent:
#   claude  →  /continuity:make-video "A 15s reel announcing …"
npx ct check my-video   # the gate
npx ct board my-video   # offline storyboard, even before scene code exists
npx ct sheet my-video   # look
npx ct render my-video  # MP4 + QC
npx ct render my-video --resolution 4k  # 16:9 or 9:16 video at double pixel density
```

Layout lives in `continuity.json` (`projectsDir`, `buildDir`, `outDir`; defaults
`projects`, `build`, `out`). `ct` finds it from any subdirectory.

A scene:

```tsx
import { scene, Stage, Safe, Stack, Label, Headline } from "continuity";

export default scene({
  view: ({ text }) => (
    <Stage bg="gradient" gradient="accent">
      <Safe>
        <Stack gap={8} class="absolute bottom-[96px] left-[96px]">
          <Label ct="label" class="text-fg">{text.label}</Label>
          <Headline ct="title">{text.title}</Headline>
        </Stack>
      </Safe>
    </Stage>
  ),
  motion: (m) => {
    m.enter("label", "fade", { at: "b1" });
    m.enter("title", "maskUp", { at: "b1+0.08", split: "lines", ease: "expressive" });
    m.camera({ scale: [1, 1.03] });
  },
});
```

## The agent layer (Claude Code plugin)

The plugin (`plugin/`, namespaced `continuity:`) holds:

- **Skills:** `continuity` (the loop + API), `motion-craft` (timing, easing,
  choreography, composition — with numbers), `kinetic-type`, `product-launch`,
  `critique` (5-axis rubric), `hyperframes-ref`.
- **Agents** include `director`, `concept-critic`, `board-critic`, `scene-builder` and `critic`.
- **Commands:** `/continuity:make-video`, `/continuity:iterate`, `/continuity:review`,
  `/continuity:render`, `/continuity:setup`.
- **Hooks:** every project edit runs `ct lint` and feeds errors back; the agent
  can't declare "done" while a changed project hasn't passed `ct check`; session
  start reports the toolchain (and installs dependencies in cloud sessions).
  Silent in repos that don't use Continuity.

`ct init` adds the hard rules to your `CLAUDE.md` (a managed block) and allows
`Bash(npx ct:*)` — plugins can't grant permissions themselves.

## Any MCP client (Cursor, Codex, VS Code, Claude Desktop, …)

`ct mcp` is a stdio MCP server with the whole studio as tools. Contact sheets,
stills, motion strips and compare packs come back **as images**; gate findings come
back as **structured data**. The guides (motion craft, critique rubric, API) are
resources, and `make-video`, `board-critique` and `review` are prompts.

```json
{
  "mcpServers": {
    "continuity": {
      "command": "npx",
      "args": ["-y", "--package=@litterthanlit/continuity", "ct", "mcp"],
      "env": { "CT_ROOT": "/absolute/path/to/your/repo" }
    }
  }
}
```

`npx ct mcp --config` prints this for Claude Desktop, Cursor, VS Code, Codex and Claude Code.

| Group | Tools |
|---|---|
| Setup | `doctor` · `init_repo` · `list_projects` · `new_project` |
| Project files (sandboxed to a project's sources; writes return lint findings) | `list_project_files` · `read_project_file` · `write_project_file` |
| Gate | `lint` · `check` · `timeline` |
| Storyboards | `board` · `board_critique` · `animatic` · `board_review` (inspect only) |
| Eyes (images) | `direction` · `product_proof` · `video_review` · `av_critic` · `stills` · `contact_sheet` · `motion_strip` · `motion_analysis` |
| Campaigns | `campaign` |
| Ship | `mix` · `render` · `release` · `report` |
| Bookkeeping | `status` · `score` · `compare` · `verdict` · `feedback` · `restore` |
| Reference | `catalog` |

Every operation runs in a fresh `ct` child process, so scene edits are always
picked up and nothing but the protocol touches stdout. Long checks and renders
send progress notifications; if your client caps tool calls (often 60s), raise the
timeout or use `check` with `scene` and `render` with `draft` while iterating.
Claude Code users don't need this: the plugin drives `npx ct` directly.

## Review the story before building the film

Use this optional workflow after choosing a direction. The board and animatic work even if no scene code exists. Add the same `--cut 15 --aspect 9:16` to each command for a campaign variant.

```sh
npx ct board my-video
npx ct board-critique my-video --json
npx ct animatic my-video
npx ct board-review my-video
```

1. **Critique.** Give the packet to a fresh visual reviewer. They inspect every picture, challenge the story and originality, identify what to keep, and return a concrete observation for each panel. They submit the completed template with `npx ct board-critique my-video --file -` over stdin. The diagnostics flag missing pictures, phone legibility and timing risks. They cannot substitute for a written review. Independence and viewing are reviewer attestations.
2. **Watch.** Open the animatic's `index.html` beside `animatic.mp4`. Play, scrub, step with the arrow keys, jump to a shot or cue, or hide the notes. Drawings interpolate between poses, built scenes play actual motion, and missing pictures hold an explicit placeholder. The preview is silent. Sound cues are timing notes. Check the warnings for approximations.
3. **Decide.** The operator reviews the exact pictures and timing, then runs `npx ct board-review my-video --decision approve` in their own terminal. Type the fresh challenge and optionally a private reason. To decide separately, use `--scope look` (the first panel), `--scope composition`, `--panel <id>` or `--scope timing`. Use `--decision reject` to send work back or `--decision undo` to reverse the latest decision on that board. The challenge guards against accidental automation. It cannot verify the identity of whoever controls the terminal. Never delegate it to an agent.
4. **Hand off.** `npx ct board-review my-video --require` exits unsuccessfully until a current critique recommends presentation and the selected decisions are approved. Give the builder the accepted board digest, panel IDs, adjacent poses, timings and exceptions. A retime reopens timing. Unchanged panel compositions can carry forward. Production checks and release review remain separate.

To compare the film with its drawings after production, run `ct animatic my-video --drawn` (MCP `drawn: true`). Every panel needs a drawing. This renders the current poses on the same clock, saves a separate snapshot and leaves the regular animatic in place for timing review.

After `ct review my-video`, use the full digest printed by the drawing study.

```sh
npx ct board-compare my-video --animatic <drawn-study-digest>
```

Open the printed HTML file offline. **Compare** plays the drawing and reviewed
MP4 on a single clock. Switch to **Film** or **Storyboard** without losing your
place. Select a shot, step with ← / → or hold Shift to jump between shots.
The film's soundtrack plays in all three views when present. Press M to mute.
The default embeds H.264 in MP4. For browsers without H.264 support, export with
`--format webm` (VP9 and Opus). Either way you get one offline HTML file.

The export contains the pictures, soundtrack, project slug, panel IDs and timing.
Check those before sharing. Private review notes stay local. The command accepts
the current master cut and shape, including a reviewed draft. If the board changed,
make a fresh drawing study. For campaign variants use their own review players.
Use the original encode for playback sign-off. MCP exposes the same export as
`board_compare` with `slug`, `animatic` and optional `format` (`mp4` or `webm`).

Revisit earlier evidence with `ct board my-video --snapshot <board-digest>` or `ct animatic my-video --snapshot <animatic-digest>`. Capture the owner's exact words using `ct feedback my-video --board <board-digest> --panel <id> --file -` or `ct feedback my-video --animatic <animatic-digest> --at 2.5 --file -`. These notes do not change approvals.

By default, the project’s ignored `.continuity/` directory holds snapshots, animatics, private critiques, decisions and feedback. On ephemeral machines, back it up privately. To keep critiques and decisions outside the checkout, set `CT_BOARD_REVIEW_DIR` to an existing absolute private directory dedicated to this workspace. Git must ignore the records if the directory is inside another checkout. This setting does not move earlier records, media or feedback. Keep private records out of shared repositories.

## CLI

`npx ct <command>` — `init · new · concepts · memory · library · revise · board · board-critique · animatic · board-review · board-compare · build · lint · check · timeline · stills · sheet ·
strip · campaign · direction · proof · mix · review · critic · release · render · motion · status · score · compare · verdict · feedback · restore · report ·
docs · licenses · gate-status · doctor · mcp`. `npx ct <command> --help` for options.

## Design system: litt

Continuity has one look, **litt** — Nick's design language
([litt.md](https://github.com/litterthanlit/litt.md)): technical precision, lit from
above. The translation from web UI to video is
[`docs/decisions/0006-litt-house-language.md`](docs/decisions/0006-litt-house-language.md).

- **Colour:** two first-class themes, `litt-dark` and `litt-light` — warm stone neutrals,
  one cobalt accent that behaves like light (at most one accent fill per frame, on the
  primary action), and five data hues that only ever carry data.
- **Type:** Geist and Geist Mono, three weights by role (400 text, 500 titles, 600 labels),
  two inks, one display step per scene (112px) over title / body / small / label. Rank comes
  from weight, ink and space before size; emphasis is an ink step, not an accent word.
- **Material:** a backdrop is one colour or a moving field, never a faint gradient
  (docs/decisions/0011): `bg="solid"` (the canvas, the default), or `bg="gradient"` with a
  bold WebGL field (`accent`, `aurora`, `ember`, tuned for each theme) on the hero and the end
  card. Type on a field takes one ink, `fg`; `ct check` samples a field scene every half second
  for contrast. Flat surfaces with 2px hairlines and a top highlight, zero-offset glows on
  floating UI, static grain. Nothing material moves but the field, which drifts on its own.
- **Motion:** litt's tiers — a 100ms instant tween, a responsive spring (the default) and one
  expressive spring per scene (bounce 0.12) — exits at 0.75× that never bounce, 32px travel,
  40ms staggers, the camera's ≤ 3% push (and a field's own drift) as the only ambient life.
  Transitions are cuts on the beat plus crossfade, dip, push and a feathered wipe.
- **Registers:** the same look, two energies. `calm` (the default) is the above; `energetic`
  is for brand reels, recaps and montages — steep in-outs for UI and camera, springs that
  overshoot for things that act like objects, linear for machines, a camera that flies through
  depth (`depth`), bursts answered by holds, copy that types or wipes, imagery treated into the
  palette on a static grid. Set `"register"` on the storyboard or a scene; the lint follows
  ([`docs/decisions/0007`](docs/decisions/0007-registers.md), gallery `projects/_energetic`).
- **UI kit:** litt's components at 2× (windows, browsers, phones, cards, buttons, tags,
  segmented controls, toasts, sidebars, lists, code, terminals, charts, stats, cursor).
- **Gates:** the `litt-*` source rules (weights, case, gradients, radii, shadows, accent text,
  hex) and the motion rules (bounce, the expressive budget, material, properties, travel,
  camera drift, loops) fail anything off-language, with a `litt-allow` escape for a reasoned
  exception.

Galleries: `projects/_kit`, `projects/_type`, `projects/_transitions`, `projects/_energetic`; the generated catalog is
in `plugin/skills/continuity/reference/`.

## Developing Continuity

This repo is both the product and its own first user: `pnpm install` links the
package to itself, so `npx ct` here runs the same launcher users get, and
`.claude/` symlinks the plugin's skills/agents/commands for in-repo sessions.
`CLAUDE.md` is the constitution.

```bash
pnpm install                        # Node ≥ 22, ffmpeg on PATH; uses a local headless Chrome
pnpm verify                         # typecheck + eslint + unit tests
pnpm bench study                    # local render and blind review of three paired launches
CT_SLOW=1 pnpm test                 # + browser tests: every seeded defect is caught, golden frames match
npx ct licenses                     # OSI-only production dependencies
npx ct similar example-launch       # how alike its structure is to the other films (advice only)
node scripts/pack-smoke.mjs --browser [--pm pnpm]   # the packed tarball, driven in a fresh repo
claude plugin validate ./plugin --strict
pnpm bench run --repeat 3           # headless /make-video over bench/briefs (slow; costs tokens)
```

**Releasing:** bump `version` in `package.json` and `plugin/.claude-plugin/plugin.json`,
then push a tag `vX.Y.Z` — or run the Release workflow on `main` (it tags v<version> itself). `.github/workflows/release.yml` verifies, publishes to npm
with provenance via trusted publishing (no token), cuts a GitHub release and pushes
the Docker images to GHCR (`.github/workflows/docker.yml`). Why it's
packaged this way: [`docs/decisions/0002-distribution.md`](docs/decisions/0002-distribution.md).
Before a release, change the top [`CHANGELOG.md`](CHANGELOG.md) entry from "unreleased" to the date, and release whenever a user-facing command, theme or skill changes, because the plugin installs from `main`.

## Roadmap

- Voiceover with word timings + beat-synced music (storyboard `audio` track).
- Cloud rendering.
- A web studio over the same CLI; a pairwise judge calibrated on the bench.

## License

Apache-2.0 — see `LICENSE` and `NOTICE`.
