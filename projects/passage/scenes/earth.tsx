import { El, Footage, Stage, scene } from "continuity";
import { fire, paper } from "../lib/instruments.js";

// Keep the aurora clean. Grade only the patch under the closing line.
// litt-allow: litt-gradient (local exposure correction under white type on live footage)
const shade = "radial-gradient(ellipse 52% 42% at 15% 86%, rgba(3,6,12,.76) 0%, rgba(3,6,12,.56) 53%, transparent 100%)";
export default scene({
  view: ({ text }) => (
    <Stage grain={false} style={{ background: fire }}>
      <El ct="iris" style={{ position: "absolute", inset: 0 }}>
        <Footage ct="earth" src="assets/earth.mp4" />
        <El ct="shade" style={{ position: "absolute", inset: 0, background: shade }} />
        <El
          ct="wave"
          style={{
            position: "absolute",
            left: 128,
            top: 719,
            color: paper,
            fontWeight: 500,
            fontSize: 152,
            lineHeight: 1.13,
            letterSpacing: "-.066em",
            paddingRight: 20,
          }}
        >
          {text.wave}
        </El>
      </El>
    </Stage>
  ),
  motion(m) {
    m.tween("shade", { opacity: [0, 1] }, { at: 1.18, duration: 0.6, ease: "inOut" });
    m.enter("wave", "maskUp", { at: "wave", duration: 0.65, split: "words", stagger: 0.13, ease: "out" });
    m.tween("wave", { opacity: [1, 0], y: [0, -26] }, { at: 4.2, duration: 0.35, ease: "inOut" });
    // Close around the point where the planet will be on the next frame.
    m.tween(
      "iris",
      { clipLeft: [0, 43.95], clipRight: [0, 43.95], clipTop: [0, 39.25], clipBottom: [0, 39.25], clipRound: [0, 880] },
      { at: "iris", duration: 0.49, ease: "inOut" },
    );
  },
});
