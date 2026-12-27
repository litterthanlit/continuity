import { El, Stage, scene } from "continuity";
import { City, Glint, Stars, sunset, night } from "../lib/sky.js";
import { paper } from "../lib/instruments.js";

export default scene({
  view: ({ text }) => (
    <Stage grain={0.035} style={{ background: night, color: paper }}>
      <El ct="twilight" style={{ position: "absolute", inset: 0, background: sunset }} />
      <Stars ct="stars" />
      <City />
      <El
        ct="look"
        style={{
          position: "absolute",
          width: 1600,
          left: 160,
          textAlign: "center",
          top: 310,
          fontSize: 160,
          fontWeight: 500,
          lineHeight: 1.1,
          letterSpacing: "-.067em",
        }}
      >
        {text.look}
      </El>
      <Glint x={161} y={384} />
    </Stage>
  ),
  motion(m) {
    m.tween("twilight", { y: [0, 320] }, { at: 0.13, duration: 3.37, ease: "inOut" });
    m.tween("stars", { x: [0, -36], y: [0, 104] }, { at: 0, duration: 3.5, ease: "inOut" });
    m.tween("city", { y: [0, 289] }, { at: 0.13, duration: 3.37, ease: "inOut" });
    m.tween("hills", { y: [0, -52] }, { at: 0.13, duration: 3.37, ease: "inOut" });
    m.tween("blocks", { y: [0, 30] }, { at: 0.13, duration: 3.37, ease: "inOut" });
    m.tween("bridge", { y: [0, 108] }, { at: 0.13, duration: 3.37, ease: "inOut" });
    // The station maintains its speed across the sky.
    m.formation([{ target: "glint", x: 1536, y: -121, bend: [0, -184] }], {
      at: 0,
      duration: 3.46,
      ease: "linear",
      allow: ["ease-linear"],
    });
    m.tween("glint", { scale: [0.46, 0.86] }, { at: 0, duration: 2, ease: "out" });
    m.tween("rays", { rotate: [0, 40] }, { at: 0, duration: 3.5, ease: "inOut" });
    m.enter("look", "maskUp", { at: "tilt", duration: 0.55, split: "words", stagger: 0.09, ease: "out" });
    m.tween("look", { y: [0, 32], opacity: [1, 0] }, { at: 2.28, duration: 0.46, ease: "inOut" });
  },
});
