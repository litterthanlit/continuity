# Turn once. Focus.

The camera moves from the printed scale to the matching display, then backs
out to establish the device. Both takes keep the task and time identical.
The material take isolates the digits. The enterprise take keeps the full
case visible. Compare these with the [industrial guide](../../plugin/skills/industrial/SKILL.md).

## Reproduce

From the repository root, run `npx ct check tempo --deep` and
`npx ct render tempo`. The transparent plate and the score are checked in.
The pointer and seven-segment display are animated by the scene code.

For a new plate, run `blender -b -P projects/tempo/lib/instrument.py`
with Blender 4.3 and Liberation Sans and Mono installed at the Linux paths
in the script. For new audio, run `python3 projects/tempo/lib/score.py`
with NumPy and SciPy, move the existing mix.wav and mix.vtt files aside, then run
`npx ct mix tempo` for the 11s master and
`npx ct mix tempo --sheet sound-6s.json --out assets/campaign/mix-6s.wav`
(similarly for `15s` and `30s`) for the campaign cuts. Recheck the cut after changing any source.
