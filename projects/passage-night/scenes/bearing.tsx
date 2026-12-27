import { El, Stage, scene } from "continuity";
import { abs, fill, ivory, signal, Ticks } from "../lib/night.js";

const dialInk = "#07090d",
  faded = "#a7afba",
  edge = "#ffffff35";
const label = {
  ...abs,
  width: 260,
  top: 564,
  fontSize: 108,
  fontWeight: 500,
  lineHeight: 1.2,
  textAlign: "center",
  color: faded,
} as const;

export default scene({
  view: ({ text }) => (
    <Stage grain={0.04} style={{ background: dialInk, color: ivory }}>
      <El ct="dial" style={fill}>
        {/* litt-allow: litt-gradient (reflected sky along a black glass compass) */}
        <div style={{ ...fill, background: "radial-gradient(ellipse at 42% 0%, #415267 0%, #151e2a 32%, #06080b 77%)" }} />
        <div style={{ ...abs, top: 355, height: 2, left: 0, right: 0, background: edge }} />
        <El ct="scale" style={fill}>
          <div style={{ ...abs, left: -565, top: 395 }}>
            <Ticks count={40} pitch={38} height={138} />
          </div>
          <El ct="west" style={{ ...label, left: 260 }}>
            {text.west}
          </El>
          <El
            ct="nw"
            style={{
              ...label,
              left: 661,
              width: 590,
              top: 528,
              fontSize: 244,
              letterSpacing: "-.07em",
              paddingRight: 14,
              color: ivory,
            }}
          >
            {text.nw}
          </El>
          <El ct="north" style={{ ...label, left: 1400 }}>
            {text.north}
          </El>
        </El>
        <El ct="needle" style={{ ...abs, top: 242, left: 912, width: 96, height: 96, filter: "drop-shadow(0 6px 23px #ff632d70)" }}>
          <svg width="96" height="96" viewBox="0 0 96 96">
            <path d="M8 4H88Q95 4 91 12L53 88Q48 98 43 88L5 12Q1 4 8 4" fill={signal} />
          </svg>
        </El>
      </El>
    </Stage>
  ),
  motion(m) {
    m.tween("scale", { x: [231, 0] }, { at: 0, duration: 1.29, ease: "out" });
    m.tween("needle", { y: [-10, 0] }, { at: 1.18, duration: 0.32, ease: "responsive" });
    m.tween("dial", { scale: [1.04, 1], y: [16, 0] }, { at: 0, duration: 1.8, ease: "inOut" });
  },
});
