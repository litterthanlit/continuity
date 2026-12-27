# Motion library · editorial study log

Run `pnpm ct library --browse` to play the collection. Open the generated page
in a local browser with MP4 support. The [manifest](../../templates/library/index.json)
records absolute source frames with an exclusive end, the source MP4 digest
and the extracted clip digest. Six excerpts total 21.5 seconds.

## Selection

These are editorial studies of previously authored fictional examples in this
Apache-2.0 repository. The editorial reviewer inspected the timed frames,
compared both Passage framings, checked the pacing cut and listened to the
Kora recording excerpt. The captions describe observations to test. No
client feedback or owner preference is attributed to these entries.

| Entry | Source and usage basis | What to inspect |
| --- | --- | --- |
| [Tempo turn](../../templates/library/tempo-turn.mp4) | [Tempo](../../projects/tempo/treatment.md), landscape 15s campaign cut, 0–3s. Original product plate and motion, silent. | Follow the orange index to 25. |
| [Passage proof](../../templates/library/passage-proof.mp4) | [The reminder](../../projects/passage-night/treatment.md), 3.1–6.1s, silent. [Artwork credits](../../projects/passage-night/assets/CREDITS.md). | The destination stays visible when the bell becomes a check. |
| [Ledgerly type](../../templates/library/ledgerly-type.mp4) | [Five more months](../concepts/ledgerly/brief.md), silent original 0–5s study. Geist under OFL. | Read the claim and verify it against the ruler. The numbers are illustrative. |
| [Kora breath](../../templates/library/kora-breath.mp4) | [Kora](../../projects/kora/treatment.md), 12–16.5s, silent. Original industrial artwork. | At 14s the dark, busy pad performance gives way to a quiet product lineup. |
| [Kora glass](../../templates/library/kora-glass.mp4) | [Kora recording](../../projects/kora/lib/score.py), 5–8s. Retains the film's original synthesized mix. | Listen to the four attacks and count the waveform peaks with sound off. |
| [Passage crop](../../templates/library/passage-crop.mp4) | Same artwork as Passage proof. Three-second silent cinematic pilot B, starting at forecast +1.3s. Frames are local to the 15 fps pilot. | The [pilot decision](../../projects/passage-night/treatment.md) rejects the offset push because the right-hand ring leaves the screen. |

The examples retain their original source terms and attribution. They are
provided for motion study. A reference does not grant endorsement, factual
claims, access to a client's project or permission to copy a different brand's
assets. Review each new source and its rights separately.

## Rebuilding the source footage

Use a fresh checkout with the documented toolchain. The source hashes identify
the particular encodes reviewed. Changing the toolchain can change their bytes.
Treat a regenerated clip as a new candidate for editorial review.

```sh
pnpm ct campaign tempo --seconds 15 --aspect 16:9
# Use the exact returned variant name as $cut.
pnpm ct check "$cut"
pnpm ct render "$cut"
pnpm ct check passage-night
pnpm ct render passage-night
pnpm ct direction passage-night --scene forecast --a material --b cinematic --at 1.3
pnpm ct check kora
pnpm ct render kora
node --import tsx bench/concepts/ledgerly/render.mjs rewind
```

For each master, take the indicated window from `out/<slug>/latest.mp4`.
Use the emitted `b.mp4` for the camera counterexample and
`bench/concepts/ledgerly/rewind.mp4` for the typography study. Extract into
a temporary location with FFmpeg using the times above. For Kora glass replace
`-an` with `-c:a aac -b:a 160k`.

```sh
ffmpeg -ss "$start" -i "$source" -t "$duration" -vf scale=960:540:flags=lanczos \
  -pix_fmt yuv420p -c:v libx264 -preset fast -crf 18 -threads 3 -an \
  -map_metadata -1 -movflags +faststart "$study.mp4"
```

Each addition needs a written lesson, attribution and rights basis, reviewer,
failure, concrete exercise, measured time range and a checked media digest.
Keep private feedback and campaign evidence out of the shipped files.

## Apply one idea twice

See [Noctra and Papira](transfer/README.md). Each pair changes only the
camera treatment. Run `CT_SLOW=1 pnpm exec vitest run tests/library*.test.ts`
for archive, consent, media, playback, isolation and removal checks.
