import { El, Stage, scene } from "continuity";
import { abs, ivory, signal, Skyline } from "../lib/night.js";

export default scene({
  view: ({ text }) => (
    <Stage grain={false} style={{ color: ivory }}>
      <Skyline />
      <El ct="point" style={{ ...abs, top: 323, left: 618, width: 44, height: 44, borderRadius: "50%", background: ivory }} />
      <El ct="mark" data-layout-ignore style={{ ...abs, left: 462, top: 338, width: 207, height: 207 }}>
        <svg viewBox="0 0 207 207" width="207" height="207" fill={signal}>
          <path d="M8 175Q32 65 159 39Q75 77 57 175ZM80 175Q102 107 187 78Q138 114 132 175Z" />
        </svg>
      </El>
      <El
        ct="name"
        style={{
          ...abs,
          left: 698,
          top: 303,
          fontSize: 207,
          lineHeight: 1.17,
          fontWeight: 500,
          letterSpacing: "-.078em",
          paddingRight: 26,
        }}
      >
        {text.name}
      </El>
      <El
        ct="call"
        style={{
          ...abs,
          left: 712,
          top: 571,
          fontSize: 72,
          lineHeight: 1.16,
          fontWeight: 400,
          letterSpacing: "-.048em",
          paddingRight: 14,
        }}
      >
        {text.call}
      </El>
    </Stage>
  ),
  motion(m) {
    m.tween("point", { scale: [0.3, 1] }, { at: 0, duration: 0.43, ease: "expressive" });
    m.tween("mark", { clipBottom: [100, 0] }, { at: 0.04, duration: 0.52, ease: "out" });
    m.tween("name", { opacity: [0, 1], x: [-36, 0] }, { at: 0.15, duration: 0.57, ease: "out" });
    m.tween("call", { opacity: [0, 1], y: [28, 0] }, { at: 0.65, duration: 0.64, ease: "out" });
    m.camera({ scale: [1, 1.025] }, { at: 0.58, duration: 3.52, ease: "inOut" });
  },
});
