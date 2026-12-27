import { Cursor, El, Path, Stage, scene } from "continuity";
import { abs, Beacon, Bell, centered, fill, ivory, signal, Skyline, Ticks, Trace } from "../lib/night.js";

const glass = "#04060a",
  silver = "#c1c6ce",
  divider = "#848995",
  ink = "#0a0c10";
const box = { ...abs, left: 180, top: 180, width: 1560, height: 720, borderRadius: 80 };
const row = {
  ...centered,
  gap: 24,
  fontSize: 60,
  fontWeight: 500,
  lineHeight: 1.16,
  letterSpacing: "-.045em",
  whiteSpace: "nowrap",
} as const;
// litt-allow: litt-gradient (grazing light on the metal edge of the instrument)
const rim = "linear-gradient(162deg,#636971,#edefeb 18%,#343944 36%,#101317 68%,#9a7359 86%,#1d1b1a)";
// litt-allow: litt-gradient (the glass is smoked behind the information)
const veil = "linear-gradient(90deg,#101318 0%,#0d1016 35%,#0c0e14ed 40%,#0c0e1400 64%)";
// litt-allow: litt-gradient (light falloff on the tabletop)
const slate = "radial-gradient(ellipse at 32% -48%,#778293,#252d39 41%,#0a0c10 80%)";

export default scene({
  view: ({ text }) => (
    <Stage grain={0.025} style={{ background: slate, color: ivory }}>
      <El ct="unit" style={fill}>
        <El
          ct="base"
          style={{ ...box, background: rim, boxShadow: "0 7px 0 #282c32,0 11px 0 #070708,0 40px 65px #000b,0 90px 102px #0007" }}
        >
          <div style={{ ...abs, inset: 4, background: glass, borderRadius: 76 }} />
        </El>
        <El ct="window" style={fill}>
          <Skyline />
          <Trace id="track" />
          <Beacon />
        </El>
        <El
          ct="trim"
          style={{ ...box, overflow: "hidden", background: veil, boxShadow: "inset 0 2px 0 2px #ffffff4d,inset 0 0 0 10px #080a0c" }}
        >
          <El ct="scale" style={{ ...abs, left: 790, top: 501, width: 586, height: 138 }}>
            <div style={{ ...abs, top: 0, left: 0 }}>
              <Ticks pitch={16} count={18} height={38} />
            </div>
            <div style={{ ...abs, top: -36, left: 279, width: 28, height: 26 }}>
              <svg width="28" height="26">
                <path d="M1 0H27L14 25Z" fill={signal} />
              </svg>
            </div>
            <El
              ct="nw"
              style={{
                ...abs,
                top: 47,
                left: 233,
                width: 120,
                textAlign: "center",
                fontSize: 50,
                lineHeight: 1.1,
                fontWeight: 500,
                letterSpacing: "-.046em",
              }}
            >
              {text.nw}
            </El>
          </El>
        </El>
        <El ct="info" style={{ ...fill, whiteSpace: "nowrap", lineHeight: 1.12 }}>
          <div style={{ ...abs, left: 282, top: 266, display: "flex", alignItems: "center", gap: 16 }}>
            <svg
              width="62"
              height="57"
              viewBox="0 0 62 57"
              fill="none"
              stroke={ivory}
              stroke-width="4"
              stroke-linecap="round"
              data-layout-ignore
            >
              <path d="M4 50H58M10 39Q17 16 39 12" />
              <circle cx="49" cy="11" r="7" fill={ivory} stroke="none" />
            </svg>
            <El ct="event" style={{ fontWeight: 500, letterSpacing: "-.04em", fontSize: 72 }}>
              {text.event}
            </El>
          </div>
          <El
            ct="time"
            style={{ ...abs, left: 273, top: 361, fontSize: 150, letterSpacing: "-.074em", fontWeight: 500, paddingRight: 18 }}
          >
            {text.time}
          </El>
          <div
            style={{
              ...abs,
              left: 287,
              top: 539,
              display: "flex",
              alignItems: "center",
              gap: 24,
              fontSize: 60,
              fontWeight: 400,
              letterSpacing: "-.038em",
              color: silver,
            }}
          >
            <El ct="bearing">{text.bearing}</El>
            <div style={{ width: 7, height: 7, borderRadius: 6, background: divider }} />
            <El ct="length">{text.length}</El>
          </div>
          <El
            ct="button"
            data-ct-ui
            style={{
              ...abs,
              left: 282,
              top: 662,
              width: 552,
              height: 120,
              borderRadius: 80,
              background: signal,
              color: ink,
              boxShadow: "inset 0 2px 3px #ffffff57",
            }}
          >
            <El ct="before" style={row}>
              <Bell size={54} />
              <El ct="action">{text.action}</El>
            </El>
            <El ct="after" style={{ ...row, background: ivory, borderRadius: 80 }}>
              <Path
                ct="check"
                viewBox="0 0 80 80"
                width={52}
                height={52}
                d="M10 41L32 62L69 18"
                stroke="currentColor"
                strokeWidth={8}
              />
              <El ct="result">{text.result}</El>
            </El>
          </El>
          <div style={{ ...abs, left: 1072, top: 856, transform: "scale(1.25)", transformOrigin: "0 0" }}>
            <Cursor ct="cursor" />
          </div>
        </El>
      </El>
    </Stage>
  ),
  motion(m, { direction }) {
    const wide = direction?.profile !== "cinematic";
    m.tween(
      "unit",
      { scale: wide ? [1.1, 1] : [1.04, 1.26], x: wide ? [0, 0] : [85, 221], rotateX: wide ? [9, 0] : [0, 0] },
      { at: 0, duration: wide ? 1.31 : 2.55, ease: "out" },
    );
    if (!wide) m.tween("unit", { scale: [1.26, 1], x: [221, 0] }, { at: 3.47, duration: 0.64, ease: "inOut" });
    m.tween("cursor", { opacity: [0, 1] }, { at: 1.73, duration: 0.21, ease: "out" });
    m.formation([{ target: "cursor", x: -225, y: -94, bend: [14, -13] }], { at: 1.72, duration: 0.73, ease: "inOut" });
    m.click("cursor", { at: "tap" });
    m.tween("button", { scale: [1, 0.94] }, { at: 2.5, duration: 0.1, ease: "out" });
    m.tween("button", { scale: [0.94, 1] }, { at: "tap", duration: 0.37, ease: "expressive" });
    m.tween("before", { opacity: [1, 0] }, { at: 2.65, duration: 0 });
    m.tween("after", { opacity: [0, 1] }, { at: 2.65, duration: 0 });
    m.tween("check", { draw: [0, 1] }, { at: 2.65, duration: 0.24, ease: "out" });
    m.tween("cursor", { opacity: [1, 0], x: [-225, -168], y: [-94, -48] }, { at: 2.78, duration: 0.31, ease: "inOut" });
    m.tween("info", { x: [0, -100], opacity: [1, 0] }, { at: 4.16, duration: 0.26, ease: "inOut", kind: "exit" });
    m.tween("base", { opacity: [1, 0] }, { at: 4.28, duration: 0.28, ease: "inOut" });
    m.tween("trim", { opacity: [1, 0] }, { at: 4.28, duration: 0.32, ease: "inOut" });
    // Land the preview on the first frame of the exterior at exactly 1:1.
    m.tween(
      "window",
      { scale: [0.642, 1], x: [300, 0], clipRight: [12.2, 0], clipRound: [94, 0] },
      { at: "open", duration: 0.77, ease: "inOut" },
    );
  },
});
