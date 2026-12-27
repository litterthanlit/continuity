import { Cursor, El, Stage, ctId, scene } from "continuity";
import { center, fire, ink, paper } from "../lib/instruments.js";
import { night } from "../lib/sky.js";
import { BearingWindow, Forecast } from "../lib/forecast.js";

const row = {
  ...center,
  display: "flex",
  justifyContent: "center",
  alignItems: "center",
  gap: 29,
  paddingRight: 13,
  fontWeight: 600,
  fontSize: 85,
  lineHeight: 1.08,
  whiteSpace: "nowrap",
  letterSpacing: "-.06em",
} as const;

export default scene({
  view: ({ text }) => (
    <Stage grain={false} style={{ background: ink, color: paper }}>
      <BearingWindow />
      <El ct="confirmation" style={{ position: "absolute", inset: 0 }}>
        <div style={{ ...center, top: 381.28 - 126.34, height: 252.68 }}>
          <El
            ct="time"
            style={{
              fontWeight: 500,
              fontSize: 225.608,
              paddingRight: 16.59,
              lineHeight: 1.12,
              letterSpacing: "-.075em",
              whiteSpace: "nowrap",
            }}
          >
            {text.time}
          </El>
        </div>
        <El
          ct="button"
          data-ct-ui
          style={{
            position: "absolute",
            left: 568,
            top: 557,
            width: 784,
            height: 189,
            background: fire,
            color: night,
            borderRadius: 108,
          }}
        >
          <El ct="before" style={row}>
            <svg
              width={79}
              height={86}
              viewBox="-45 -48 90 96"
              fill="none"
              stroke="currentColor"
              stroke-width="7"
              stroke-linecap="round"
              stroke-linejoin="round"
              data-layout-ignore
            >
              <g data-ct={ctId("bell")}>
                <path d="M-25 -8A25 25 0 0 1 25 -8Q25 12 35 18V22H-35V18Q-25 12 -25 -8Z" />
                <path d="M-10 34Q0 45 10 34M0 -40V-33" />
              </g>
            </svg>
            <El ct="action">{text.action}</El>
          </El>
          <El ct="after" style={row}>
            <svg
              width={76}
              height={78}
              viewBox="0 0 80 80"
              fill="none"
              stroke="currentColor"
              stroke-width="9"
              stroke-linecap="round"
              stroke-linejoin="round"
              data-layout-ignore
            >
              <path data-ct={ctId("check")} d="M10 41L32 62L69 18" />
            </svg>
            <El ct="result">{text.result}</El>
          </El>
        </El>
        <div style={{ position: "absolute", left: 1460, top: 860, transform: "scale(1.65)", transformOrigin: "0 0" }}>
          <Cursor ct="cursor" />
        </div>
      </El>
      <Forecast />
    </Stage>
  ),
  motion(m) {
    m.formation(
      [
        { target: "navigator", x: 480, y: 0, bend: [0, -33] },
        { target: "forecast", x: -569, y: 0, bend: [0, 33] },
      ],
      { at: 0.04, duration: 0.64, stagger: 0.065, ease: "out" },
    );
    m.tween("needle", { rotate: [34, -45] }, { at: 0.17, duration: 0.72, ease: "out" });
    m.tween("glint", { x: [789, 0], scale: [0.85, 0.46] }, { at: 2.08, duration: 0.407, ease: "inOut" });
    m.tween("navigator", { x: [480, -10] }, { at: 1.97, duration: 0.41, ease: "inOut" });
    m.tween("confirmation", { opacity: [1, 0], x: [0, -111] }, { at: 2.12, duration: 0.18, ease: "inOut", kind: "exit" });
    m.tween(
      "forecast",
      {
        scale: [0.72, 1],
        x: [-569, -1320],
        clipLeft: [33.5, 0],
        clipRight: [33.5, 0],
        clipTop: [8.6, 0],
        clipBottom: [8.6, 0],
        clipRound: [44, 0],
      },
      { at: 2.08, duration: 0.407, ease: "inOut" },
    );
    m.tween("button", { y: [90, 0], opacity: [0, 1], scale: [0.85, 1] }, { at: 0.02, duration: 0.42, ease: "out" });
    m.tween("bell", { rotate: [-15, 0] }, { at: 0.05, duration: 0.55, ease: "expressive" });
    m.tween("cursor", { opacity: [0, 1] }, { at: 0.27, duration: 0.18, ease: "out" });
    m.formation([{ target: "cursor", x: -139, y: -101, bend: [14, -11] }], { at: 0.23, duration: 0.69, ease: "inOut" });
    m.click("cursor", { at: "tap" });
    m.tween("button", { scale: [1, 0.94] }, { at: 0.96, duration: 0.1, ease: "out" });
    m.tween("button", { scale: [0.94, 1] }, { at: 1.06, duration: 0.35, ease: "expressive" });
    m.tween("before", { opacity: [1, 0], y: [0, -17] }, { at: 0.97, duration: 0.085, ease: "inOut" });
    m.tween("after", { opacity: [0, 1], y: [20, 0] }, { at: 1.055, duration: 0.125, ease: "out" });
    m.tween("check", { draw: [0, 1] }, { at: 1.07, duration: 0.25, ease: "out" });
    m.tween("cursor", { opacity: [1, 0], x: [-139, -86], y: [-101, -42] }, { at: 1.24, duration: 0.35, ease: "inOut" });
  },
});
