# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## 0.2.0 (unreleased)

### Changed

Breaking. Read this list before you upgrade from 0.1.0.

- Run `npx ct init` again after you upgrade. It updates the Continuity rules in your repo.
- Every video looks and moves differently. There is now one look, called litt.
- The themes `mono-dark`, `light-editorial` and `vivid-gradient` are removed. Use `litt-dark` (the new default) or `litt-light`.
- There is one type kit, `litt`, in Geist and Geist Mono. Themes no longer have `fonts`.
- A `theme.ts` uses new color names, such as `canvas`, `surface-1`, `line`, `fg-muted`, `fg-subtle` and `success`. Old names such as `bg`, `muted` and `positive` are ignored without an error.
- In a theme, `grain` moved to `material.grain`. `radius` is now `control` and `surface`.
- Old color classes such as `text-muted`, `bg-surface` and `border-border` now do nothing. No error is shown.
- The text sizes `mega`, `h1`, `h2`, `h3`, `lead`, `caption` and `micro` are removed. Use `display`, `title`, `body`, `small` or `label`.
- The stage backgrounds `aurora`, `spotlight`, `dots` and `mesh` are removed. A scene that asks for one gets a plain canvas, with no error.
- Use `bg="solid"`, `bg="grid"` or `bg="gradient"`. `bg="lit"`, which was never in a release, is a build error.
- The components `Eyebrow`, `Subhead`, `Pill` and `Progress` are removed. Use `Label`, `Body`, `Tag` and `Meter`.
- The components `Accent`, `Serif`, `GradientText`, `Highlight`, `Glow` and `Sheen` are removed.
- Some component props are removed: `Window glass`, `Card glow`, `Toast icon`, `BarChart highlightIndex` (now `current`) and `List` row `status` (now `tag` and `tone`).
- `Button` is now `secondary` unless you ask for `variant="primary"`.
- The element roles `subhead` and `eyebrow` are removed from the storyboard. Use `body`, `label` or the new `title`.
- The transitions `blur` and `zoom` are removed.
- The enter presets `drop`, `fadeBlur`, `scalePop`, `maskDown`, `wipeUp`, `trackIn`, `zoomIn` and `flipUp` are removed.
- The exit presets `sinkOut`, `blurOut` and `wipeOut` are removed.
- The emphasis presets `pulse`, `glow`, `nudge` and `underline` are removed. Use `ink`, `dim` or `press`.
- The duration tokens `fast`, `base` and `hero` are removed.
- The ease tokens `standard`, `enter`, `exit`, `hero`, `snappy`, `gentle` and `bouncy` are removed. Use `out`, `inOut`, `responsive` or `expressive`.
- Several of the duration and stagger tokens that remain have new timings.
- A key the storyboard does not know is now an error.
- A command flag that does not exist, a bad flag value or an extra argument is now an error.
- A `theme.ts` without a default export that is a theme is now an error.

Other changes.

- The gate has many new rules. A project that passed before may now fail or warn.
- Run `ct check` again on existing projects. The engine changed, so earlier passes no longer count.

### Added

- Two registers: `calm` (the default) and `energetic`, for brand reels and montages.
- Music: the storyboard takes a soundtrack, scenes can be timed in beats or bars, and `ct beats` shows the grid.
- New transitions: `match`, `morph`, `carry` and `portal`, plus `pixels` and `depth` for energetic scenes.
- Moving gradient backgrounds.
- WebGL shots.
- New components and moves, such as `Ring`, `DotGrid`, `NotificationStack`, `Cycle`, retyping and camera zooms.
- `ct direction` compares two treatments of one scene.
- `ct review` checks the encoded video, and `ct critic` inspects it independently.
- `ct proof` checks on-screen claims against your evidence.
- `ct release` signs off a final MP4 on your machine. It publishes nothing.
- `ct campaign` builds separate cuts for several formats.
- `ct mix` builds a soundtrack with voice ducking and effects.
- `ct check --deep` now also inspects the text on every frame.
- Docker images with a pinned Chrome and ffmpeg.
- The plugin tells you when it and the installed `ct` are different versions.

### Fixed

- `ct check` no longer passes when the browser audit did not run.
- `ct check` records a pass only for the sources it audited.
- The Stop hook also covers work that was committed during the session.
- The Stop hook says when it could not run. One unreadable project no longer hides the others.
- `ct lint --fast` no longer writes to `build/`, so it cannot disturb a running check or render.
- `ct restore` brings back every source file. It first saves what is on disk, including the Markdown it replaces.
- `ct init` no longer deletes text after a Continuity block that lost its end marker.
- `ct new` no longer overwrites your `package.json` in the projects folder.
- A brand type kit set in `theme.ts` now applies.
- A yes/no flag no longer takes the project name that follows it.
- Project and scene names are checked before they are used as paths.
- A scene file that exports no scene is now an error.
- `--json` output is no longer cut off when piped.
- The MCP server survives a cancelled or failed call.
- A loop outside its time window now rests at its base value.
- A time such as `after:card-2` now follows the element `card-2`.

## 0.1.0 (2026-10-08)

First release.
