import { El, Stage, scene } from "continuity";
import { night, Stars } from "../lib/sky.js";
import { Station } from "../lib/station.js";
import { paper } from "../lib/instruments.js";

// litt-allow: litt-gradient (thin atmospheric light around the spacecraft)
const glow = "radial-gradient(ellipse 52% 72% at 73% 54%, #233451, transparent),";
const wings = [2, 3, 4, 5, 0, 1, 6, 7].map((n) => "wing" + n);
export default scene({
  view: ({ text }) => (
    <Stage grain={0.028} style={{ background: glow + night, color: paper }}>
      <Stars ct="stars" />
      <Station />
      <El
        ct="title"
        style={{
          position: "absolute",
          top: 252,
          left: 145,
          width: 695,
          fontSize: 166,
          letterSpacing: "-.073em",
          fontWeight: 500,
          lineHeight: 1,
        }}
      >
        {text.title}
      </El>
    </Stage>
  ),
  motion(m) {
    m.tween("stars", { x: [0, -40], y: [0, 18] }, { at: 0, duration: 3, ease: "inOut" });
    m.tween(
      "craft",
      { x: [30, 0], y: [10, 0], scale: [0.19, 0.91], rotate: [16, 0] },
      { at: "open", duration: 0.72, ease: "out" },
    );
    m.tween(wings, { scaleY: [0.045, 1] }, { at: 0.08, duration: 0.73, stagger: 0.045, ease: "out" });
    m.enter("title", "maskUp", { at: 0.29, duration: 0.6, split: "lines", stagger: 0.1, ease: "out" });
    m.tween("craft", { scale: [0.91, 0.946], rotate: [0, -6], x: [0, -17] }, { at: 0.72, duration: 1.78, ease: "inOut" });
    m.tween(
      "craft",
      { x: [-17, -14], y: [0, -18], scale: [0.946, 0.26], rotate: [-6, 32] },
      { at: "fold", duration: 0.5, ease: "inOut" },
    );
    m.tween("title", { opacity: [1, 0], y: [0, -55] }, { at: 2.5, duration: 0.35, ease: "inOut" });
    m.tween("stars", { opacity: [1, 0] }, { at: 2.45, duration: 0.55, ease: "inOut" });
  },
});
