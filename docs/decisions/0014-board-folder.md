# 0014 · Keep planning outside the render

A storyboard sets film timing and copy. A visual board proposes framing. Changing that proposal must leave a checked film and its snapshots intact. Only the project’s top-level `board/` is excluded from the project hash, source lint, restore, campaign fingerprint and Stop gate. Nested folders like `lib/board/` remain film sources. Engine changes still require a new check.

The build scans path literals and resolves local module dependencies with esbuild before importing project code. Music, campaign sheets and mix inputs cannot come from the planning folder. Board drawings are regular files in `board/art/`. This protects the authoring convention. It cannot catch paths assembled at runtime or sandbox arbitrary project code. Keep all production inputs in hashed locations.

A panel revision identifies the ordered picture including copy and art bytes. Timing, sound notes and questions are separate editorial choices. A board confers no review or release status.
