# Passage · Wave back

[Brief](brief.md) · [Storyboard](storyboard.json) · [Drawings and shot briefs](board/board.json) · [Sources](assets/CREDITS.md)

Passage is an imaginary skywatching app. This 30-second study asks whether a launch can explain one interaction, then make someone want to go outside. A point seen from the ground becomes an instrument, an appointment and finally a point of light seen from space.

![Eight frames from Passage](../../docs/passage-study.jpg)

## Follow the point

| Time | Picture and sound | What to check |
| --- | --- | --- |
| 0–4 s | A bright point draws an arc above the question. A short motif sets the pace. | The eye can track the point and finish the sentence. |
| 4–7 s | A small silhouette grows into the station. The copper solar panels spread out around its pale truss. | The answer is readable while the wings deploy. |
| 7–10 s | The station gives way to a ringed mark and the first product line. The mark grows to the size of the clock. | Watch the orange point across the cut at frame 600. |
| 10–16 s | Three instruments circle the clock, then settle into a column. Their wires follow the moving faces. | Find the time before the compass lands. Read the direction, duration and altitude after it does. |
| 16–18.5 s | The dial fills the screen. A compass and a live drawing of the skyline flank a reminder button. | The time stays still across frame 960. The tap changes the bell into a check. Read the result before the right window opens. |
| 18.5–22 s | The same skyline fills the frame. The bridge and the mountains move at different speeds as the view tilts. | Follow the light over the river even with sound muted. |
| 22–27 s | The score opens up. Look down at the lights from the station. The iris closes around a small patch of Earth. | Let the reversal register before “Wave back.” Check the type over the changing exposure. |
| 27–30 s | The iris becomes the mark. The point completes a final arc over the invitation. | Give the name and the invitation a clean hold on orange. |

## Directing the pilot

The [six-second dial shot](scenes/orbit.tsx) came first. The cinematic branch keeps the clock small on a dark field and the satellites close in. The material branch begins almost inside the clock, pulls back onto warm paper and spreads the instruments out. The paper version won the production choice because the eye finds the time first and the wiring stays distinct when reduced. Both branches use the same copy. Compare them with the commands below.

The next decision came from the encoded draft. A solitary button was easy to read, but the jump outside was abrupt. The second version opens a crop of the [actual skyline](lib/forecast.tsx) into the exterior. Giving the confirmation a longer hold cleared a frame-level reading warning. The current [board](board/board.json) includes that revision.

The drawings describe staging, order and movement. They use a common dark ground for legibility. The film changes paper, ink and lighting. The drawings hold a single photograph for the orbital shot. The film plays 150 different exposures.

## Reproduce from a checkout

Use the repository toolchain with Chrome and FFmpeg. The drawings, original score, vector art and archival time-lapse are local. The project needs no network access at render time.

```sh
pnpm -s ct proof passage
pnpm -s ct assets passage --require
pnpm -s ct board passage
pnpm -s ct animatic passage --drawn
pnpm -s ct direction passage --scene orbit --a material --b cinematic --at 1.5
pnpm -s ct check passage --deep
pnpm -s ct stills passage
pnpm -s ct sheet passage --anchors
pnpm -s ct render passage --resolution 4k --workers 2
pnpm -s ct review passage --at 3.97,7.53,9.98,15.98,17.1,18.42,26.9
pnpm -s ct critic passage
```

Open the paths printed by the board and animatic commands. The drawing study is silent and has its own digest. For a regular timing review, omit `--drawn`. The latter plays any finished scenes. The pilot sheet and two silent clips live under `projects/passage/.continuity/pilots/orbit/`.

The 4K master is `out/passage/latest-4k.mp4` at 3840 × 2160, 60 fps, 1,800 frames. Omit `--resolution 4k` for the native 1920 × 1080 master. Review the encode you intend to use at normal speed with audio and again at phone width muted. Renders, review history and personal decisions stay outside version control.

## Limits of this study

The location and pass details are illustrative. [Product evidence](assets/product.json) binds the fictional values to the brief. The view from orbit is archival and depicts a different place and time. See [source and credit notes](assets/CREDITS.md) before reusing the photography.

This is one directed landscape film. It demonstrates how to author the interaction and the handoffs. It gives no blind preference result, owner approval, product prediction or evidence about other briefs. The typography and theme changes are local to Passage.
