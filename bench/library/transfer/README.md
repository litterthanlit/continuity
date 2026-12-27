# Transfer study · one principle, two brands

Can a director take a lesson from a timer and still make two different films?
These are paired, authored camera studies. The director retrieves a reference
to select a camera treatment. Neither brand has a prior film or preference
record in this exercise.

**Reference** — `studio/tempo-turn`, Tempo T–01, frames 0–89 at 30 fps.
Track the moving control until the effect becomes readable, then let the
result hold.

## Two four-second briefs

| Product | What the viewer should understand | Whole-product control | With the reference |
| --- | --- | --- | --- |
| Noctra | A 35 mm prime lens opens from ƒ8 to ƒ2. Keep the markings and the iris physically connected. | [A slow push toward the barrel](noctra-off.mp4) | [Follow the engraved stops, then pull back to the open iris](noctra-on.mp4) |
| Papira | Drag the seam to proof two inks on a botanical print. Preserve the lettering across the split. | [A slow push toward the sheet](papira-off.mp4) | [Travel with the handle, then settle on the complete print](papira-on.mp4) |

In each pair the artwork, interaction, timing, light and silence are identical.
Only the camera changes. The control receives no retrieved entries. The other
run uses the Tempo citation to choose the alternate motion branch. Both
branches are hand-authored. This demonstrates transfer and gives a reviewer
a choice. It supplies no evidence yet of a general preference or quality gain.

## Compare the motion

Run `node --import tsx bench/library/transfer/compare.mjs /tmp/transfer.html`
from the checkout and open the new HTML file. The offline viewer keeps both
sides on one clock. Press the arrow keys to step, toggle half speed or swap
the order. Watch how long it takes to read the new aperture and how soon
the ink coverage becomes clear. The export refuses to overwrite an existing
file. If the owner has removed the cited study, the export stops.

Watch both orders before judging. Can you read the aperture setting and see
the iris change? Is the seam easy to follow without losing the whole design?
The wider control may be preferable when the full context matters early.

## Reproduce

From the repository root with dependencies installed, Chrome and FFmpeg
available, run one or both products.

```sh
node --import tsx bench/library/transfer/render.mjs --plan
node --import tsx bench/library/transfer/render.mjs noctra
node --import tsx bench/library/transfer/render.mjs papira
```

The first command prints the selected citations without rendering. The
renderer calls the same selection API used by Continuity, checks that the
disabled run returns no entries and requires the positive Tempo reference
for the tracking treatment. A missing, removed or disabled reference stops
the exercise before rendering. It never substitutes another study.

The script makes disposable projects, runs `ct check` and `ct render` at
1920 × 1080, then encodes four silent 1280 × 720 H.264 clips at 30 fps in
this directory. Each is capped at one million bytes. The shapes, lettering
and simulated products are original examples. The engraved lettering and
small brand signature use the bundled Geist face. The work follows the
repository [license](../../../LICENSE) and [notices](../../../NOTICE).
