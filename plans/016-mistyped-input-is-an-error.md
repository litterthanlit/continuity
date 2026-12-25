# Plan 016: Mistyped input is an error, not a silent default

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving on. If
> anything in "STOP conditions" occurs, stop and report; do not improvise. When
> done, update this plan's row in `plans/README.md`, unless a reviewer
> dispatched you and told you they maintain the index.
>
> **Drift check (run first)**: `git diff --stat 0085ceb..HEAD -- src/cli src/spec src/build/build.ts src/themes/kits.ts tests`
> Plans 013 to 015 legitimately changed `src/cli/commands/{lint,gate-status,iterate}.ts` and
> `src/cli/lib/{check,project,store}.ts`. Any other mismatch with "Current state" is a STOP.

## Status

- **Priority**: P1 · **Effort**: M · **Risk**: MED (input that was ignored now fails) · **Depends on**: 013, 014, 015 · **Category**: bug
- **Planned at**: commit `0085ceb`, 2026-12-24

## Why this matters

Agents write the storyboard and drive the CLI, so typos are certain. Today they vanish: `"blurr": true`
or a scene key `"tranzition"` is stripped and the film renders with defaults; `ct render x --drfat`
would run a full final render; `theme.ts` without a default export renders a client film in the
house theme; and a brand type kit in `theme.ts` is overridden by the `"type": "litt"` that every
`ct new` storyboard contains. After this plan each one is reported, or works.

## Current state

- `src/spec/storyboard.ts`: `BeatSchema`, `MusicSchema`, `TransitionSchema` (its inner `z.object({…})`
  before `.superRefine`), `ElementSchema`, `SceneSchema`, `StoryboardSchema`, and the nested `format`,
  `format.campaign` and `format.campaign.reviews[]` are plain `z.object`, which strips unknown keys. The small time
  objects are already `.strict()`. `parseStoryboard` formats issues as `path: message`.
  Other users: `src/spec/campaign.ts` (`SceneSchema`, `SceneSchema.shape`, `StoryboardSchema.parse`) and
  `src/cli/commands/critic.ts:77,85` (`StoryboardSchema.parse(board)`).
  All 18 storyboards in the repo have no unknown keys today.
- `src/build/build.ts:119-126`:

  ```ts
  async function loadTheme(srcDir: string, name: string): Promise<Theme> {
    const file = join(srcDir, "theme.ts");
    if (existsSync(file)) {
      const theme = defaultExport<Theme>(await import(pathToFileURL(file).href));
      if (theme) return theme;
    }
    return getTheme(name);
  }
  ```

  Its caller turns a throw into a build error with rule `theme`.
- `src/themes/kits.ts:88-93`:

  ```ts
  /** The kit a build uses: an explicit name (storyboard `type`), else the theme's own `type` (theme.ts), else litt. */
  export function resolveKit(theme: Theme, name?: string): TypeKit {
    if (name) return getKit(name);
    if (theme.type) return typeof theme.type === "string" ? getKit(theme.type) : theme.type;
    return littKit;
  }
  ```

  `KIT_NAMES` is `["litt"]` only, so a storyboard `type` can only ever name the house kit; a
  `defineKit(…)` object in `theme.ts` is a deliberate brand choice. `build.ts:224-232` emits an
  `info` `type-conflict` ("storyboard type … overrides …") when names differ. `tests/css.test.ts:35-38` covers `resolveKit`.
- `src/cli/lib/args.ts`: `parseArgs(argv)` accepts any `--flag`, and a flag swallows the next token unless it
  starts with `--` (so `--deep my-video` loses the project). `flagBool` is false for any value but
  `true`/`"true"`/`"1"`. `flagNum` and `flagNums` throw plain `Error` for a non-number.
- `src/cli/lib/command.ts`: `interface Command { name; summary; usage; run(args) }`. `src/cli/index.ts` finds the
  command, calls `parseArgs(rest)`, handles `--help`, runs it; `UsageError` prints the message and usage and exits 2;
  anything else prints `e.stack` and exits 1.
- MCP (`src/mcp/tools.ts:73`) passes flags as `--key=value`, e.g. `--fast=true`; `init` gets a bare `--no-claude`.
- Some commands call others in process with a hand-made `Args` (critic, campaign, review); those calls bypass `index.ts` and need no change.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Install (fresh worktree) | `PUPPETEER_SKIP_DOWNLOAD=1 pnpm install --frozen-lockfile --prefer-offline` | exit 0 |
| Typecheck | `pnpm typecheck` | exit 0 |
| Lint | `pnpm lint` | exit 0 |
| One test file | `npx vitest run tests/<file>.test.ts` | all pass |
| All unit tests | `pnpm test` | all pass (354 passed, 30 skipped before this work) |
| Browser suite | `CT_SLOW=1 CT_BUDGET=0 npx vitest run tests/browser.slow.test.ts` | all pass, about 60s |

## Scope

**In scope**: `src/spec/storyboard.ts`, `src/spec/nearest.ts` (create), `src/build/build.ts` (only `loadTheme` and the
`type-conflict` block), `src/themes/kits.ts` (only `resolveKit`), `src/cli/lib/args.ts`, `src/cli/lib/command.ts`,
`src/cli/index.ts`, every file in `src/cli/commands/` (**only** to add the declarations of Step 3 and correct `usage`),
`plugin/skills/continuity/reference/api.md` (the brand-kit paragraph near line 275),
`tests/args.test.ts`, `tests/cli.test.ts`, `tests/css.test.ts`, `tests/strict-input.test.ts` (create).

**Out of scope**: `src/mcp/`, `src/spec/campaign.ts`, `src/motion/`, any project or template file, `package.json`.

## Git workflow

- Work on the branch your worktree is on. One commit per logical unit.
- Message style, from `git log`: `Area: what is now true`, e.g. `CLI: a --json document reaches a pipe whole`, `Gate: a check records only the sources it audited`.
- Do NOT push or open a PR. Do NOT add model names to commits or code.

## Steps

### Step 1: `nearest`

`src/spec/nearest.ts`: `export function nearest(word: string, known: readonly string[]): string | undefined`: the closest
name by edit distance (case-insensitive; count a swap of neighbours as one edit) if it is at most
`max(1, floor(word.length / 3))` away. No dependency.

### Step 2: Strict storyboard

Add a local helper in `storyboard.ts` that wraps `z.strictObject(shape, { error })`, where `error` returns, for
`issue.code === "unrecognized_keys"`, a message such as `unknown key "blurr" (did you mean "blur"?)`, or with no near name
`unknown key "foo" (known: type, duration, …)`, and `undefined` for other codes so zod's own messages stay. This zod
4.6 behaviour is verified: the message is used, `.shape` still works, and `.superRefine().transform()` can follow.
Use it for all the plain objects listed above, including the nested ones.

**Verify**: `for p in example-beat example-launch example-logo example-type kora tempo _kit _smoke _type _transitions _energetic _launch _flow _backgrounds; do npx ct lint $p --storyboard | tail -1; done` → every line has `0 error(s)`.
`npx vitest run tests/campaign.test.ts tests/critic.test.ts` → pass.

### Step 3: Declared flags

- `Command` gets two required fields: `flags: Record<string, "boolean" | "number" | "numbers" | "string">` (name → what
  value it takes; `{}` for none) and `positionals: number` (the most it accepts).
- `parseArgs(argv, flags?)`: with `flags` given, a flag declared `boolean` never takes the next token. Without it, behaviour is unchanged.
- Add `validateArgs(args, cmd)` in `args.ts`; `index.ts` calls it after the help branch and inside the `try`. It throws `UsageError` for:
  an unknown flag (`unknown flag --drfat (did you mean --draft?)`); a `boolean` whose value is not `true`, `false`, `1` or `0`;
  a `number`/`numbers`/`string` flag with no value; a number that does not parse; more positionals than allowed (name the first extra one).
  `--help` and `--h` are always known. Values stay as parsed; do not convert them.
- Make `flagNum` and `flagNums` throw `UsageError` instead of `Error` (move the class above them if needed).
- Read each command and declare exactly the flags it reads. Expected:

  | Command | flags | positionals |
  |---|---|---|
  | init | no-claude, claude: boolean | 0 |
  | new | aspect, theme, type, title: string | 1 |
  | campaign | seconds: number; aspect: string; preview, render: boolean | 1 |
  | direction | scene, a, b, theme-a, theme-b: string; at: number | 1 |
  | mix | sheet, out: string | 1 |
  | review | at: numbers | 1 |
  | critic | rounds: number; gemini: string | 1 |
  | proof, build | json: boolean | 1 |
  | release | justify: string | 1 |
  | lint | scene: string; storyboard, fast, json: boolean | 1 |
  | check | scene: string; deep, json, snapshots: boolean | 1 |
  | timeline | scene: string; json: boolean | 1 |
  | stills | at: numbers; beats: boolean; scene: string | 1 |
  | sheet | every, per: number; scene: string; anchors: boolean | 1 |
  | strip | scene: string; from, to, frames: number | 1 |
  | render | draft, force: boolean; quality, format: string; workers: number | 1 |
  | motion, beats, status, report | none | 1 |
  | score | intent, composition, typography, temporal, craft: number; playback, note, file, critique: string | 1 |
  | compare | frames: number | 3 |
  | verdict | winner: number; reason: string | 3 |
  | restore | none | 2 |
  | docs | print: boolean | 0 |
  | licenses | verbose: boolean | 0 |
  | gate-status | json: boolean; since: string; after: number | 0 |
  | doctor | none | 0 |
  | mcp | config: boolean | 0 |

  If the code reads a flag missing here, declare it and say so in your report. Add undocumented ones to `usage` (`new --type` is one).
- Expected failures should not print a stack: in `index.ts`, print `e.message` for any `Error`, plus the stack only when
  `process.env.CT_DEBUG` is set, and otherwise one line saying to set `CT_DEBUG=1` for it. Exceptions that are clearly bugs
  (`TypeError`, `ReferenceError`, `RangeError`) keep printing the stack.

**Verify**: `npx ct lint example-type --storyboard --sceen hook; echo $?` → names `--scene`, prints usage, `2`.
`npx ct lint --fast _smoke; echo $?` → `0`. `npx ct check _smoke --deep=yes; echo $?` → `2` at once. `npx ct release example-type; echo $?` → one message, no stack, `1`.

### Step 4: `theme.ts` must export a theme

In `loadTheme`, if the file exists but has no default export, or the default is not an object with a `colors` object, throw an
`Error` whose message says that theme.ts has no default export and shows `export default defineTheme("litt-dark", { … })`. Check a real theme's shape in
`src/themes/index.ts` first.

### Step 5: A brand kit in `theme.ts` wins

`resolveKit`: an unknown `name` still throws; otherwise a kit **object** on the theme wins; then `name`; then the theme's
kit name; then litt. Update its comment. The `type-conflict` block in `build.ts` can then never be true as worded:
remove it if so. A scene's own `type` keeps overriding for that scene. In `api.md`, extend the brand-kit
paragraph with one complete example (`defineTheme("litt-dark", { type: defineKit("litt", { name: "acme", roles: { display: { weight: 600 } } }) })`), saying
it applies whatever the storyboard's `type`, and correct the font list to what `plugin/skills/typography/SKILL.md:12-13` says.

### Step 6: Tests

- `tests/strict-input.test.ts`: `nearest`; `parseStoryboard` rejects an unknown key at the top level, in `format`, a scene, a transition,
  `music`, a beat and an element, with the path and suggestion; every storyboard under `projects/` and `templates/project` has no
  "unknown key" issue; `theme.ts` with only a named export fails the build with rule `theme` (follow how
  `tests/scene-export.test.ts` makes a throwaway project); a brand kit reaches `buildProject(...).typeKit` with storyboard `type: "litt"` set.
- `tests/args.test.ts`: `validateArgs` cases for each error above, plus a boolean flag before the project name.
- One guard against drift: for every command, each `--flag` in its `usage` is declared, and each declared flag appears in its `usage`
  (allow `init --claude`). Export `COMMANDS` from a side-effect-free module if needed: `index.ts` runs `main()` on import, so move the
  array to `src/cli/commands/index.ts` and import it from there.
- `tests/cli.test.ts`: a misspelt flag exits 2.
- `tests/css.test.ts`: kit object beats storyboard `type`.

**Verify**: `pnpm verify` → exit 0; the browser suite → all pass; `CT_SLOW=1 npx vitest run tests/mcp.test.ts` → all pass (MCP passes only declared flags).

## Done criteria

- [ ] All commands in Step 6's Verify exit 0
- [ ] The four Step 3 invocations behave as stated
- [ ] `grep -n "z.object(" src/spec/storyboard.ts` shows only the already-`.strict()` time objects (or none)
- [ ] `git status` shows only in-scope files

## STOP conditions

- A storyboard in the repo, a campaign plan or a critic edit fails because of a key the code itself writes.
- An MCP tool passes a flag its command does not read.
- Strictness needs a change in `src/mcp/` or `src/spec/campaign.ts`.

## Maintenance notes

- New storyboard fields and flags must now be declared before use; the usage test catches flags.
- This breaks storyboards with stray keys: it belongs under "Changed" in the changelog (plan 017).
