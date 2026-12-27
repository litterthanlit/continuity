# Ledgerly · Runway forecast

Show startup founders and CFOs how changing a hiring plan updates their runway forecast. Keep the numbers and the decision legible together, even on a phone.

Use the [fintech dashboard brief](../../briefs/fintech-dashboard.md) for all three routes. In this example, a January hire projects 14 months of runway. Moving the hire to June changes the projection to 19 months. The dates and chart shapes illustrate the interaction. The figures come from the fictional brief and imply no guaranteed financial result.

Each silent, five-second study isolates one interaction in the same light editorial style. A full 30-second launch would also need the dashboard, burn bars, line forecast, plan control, change from 14 to 19 months, and “Try it free” close.

## Rebuild the studies

With the repository dependencies, Chromium and FFmpeg installed, run `node --import tsx bench/concepts/ledgerly/render.mjs` from the checkout. Add `decision`, `rewind` or `futures` to rebuild just that study. The script draws each frame from its timecode using the local Geist fonts and Continuity’s browser launcher.
