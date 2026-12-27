# Tempo · Keep the turn, give the name another second

Use this exercise with the repository checkout. Run `pnpm ct campaign tempo --seconds 15 --aspect 16:9`
and set `original` to the generated campaign slug printed by the command.
The baseline is 450 frames at 30 fps. Save its check, render and review.

```sh
pnpm ct check "$original"
pnpm ct render "$original"
pnpm ct review "$original"
pnpm ct revise "$original" --plan bench/revisions/tempo.json
```

[tempo.json](tempo.json) proposes protecting the first 90 frames of picture,
timing and stereo mix, plus the copy on the final card. This exercise needs no
owner decision. Remove the first edit in a temporary request to see why the
extra second needs a trim. The 480-frame proposal should fail, with trimming
`detail` among its alternatives.

| Shot | Original | Proposed | What to watch |
| --- | --- | --- | --- |
| set | 0–3s | 0–3s | Identical zoom, dial and click |
| run | 3–8s | 3–8s | Countdown into the close-up |
| detail | 8–11s | 8–10s | Faster return to the whole device |
| mark | 11–15s | 10–15s | Extra second for the name and line |

## Make the edit

Run `pnpm ct revise "$original" --create bench/revisions/tempo.json`.
Set `candidate` to the returned slug. In the **candidate's** `scenes/mark.tsx`,
add the following line in the campaign branch immediately after
`countdown(m, ctx.duration)`. The longer landing otherwise leaves the product
still for most of the hold.

```ts
m.tween("body", { scale: [f.scale, f.scale * 1.026] }, { at: 1, duration: ctx.duration - 1, ease: "inOut" });
```

```sh
pnpm ct check "$candidate"
pnpm ct render "$candidate"
pnpm ct review "$candidate"
pnpm ct revise "$original" --verify "$candidate"
```

Open the returned page locally. Check the first three seconds, jump to 8s,
then compare the landings at 10s and 11s. Swap the order and switch audio.
Both films should end at 15s. With the 48 kHz mix the protected range contains
144,000 samples in each channel. Look for four matches.

## Show that a regression fails

Create another candidate from the same original, repeat the change to the
landing, then change only the campaign camera tween in its `scenes/set.tsx`
from `ease: "inOut"` to `ease: "out"`. Keep its 2.8-second duration.
Repeat check, render, review and verify using the second candidate slug.

The picture check should fail and offer a frame to inspect. Timing, sound and
copy should still match. Run `pnpm ct revise "$original" --undo "$candidate"`
for that second proposal. Compare the returned original digest to the one
recorded at creation. `pnpm ct revise "$original"` should still show the first
proposal, and neither exercise should record an owner decision.
