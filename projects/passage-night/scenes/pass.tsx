import { El, Stage, scene } from "continuity";
import { abs, Beacon, Bell, fill, ivory, signal, Skyline, Trace } from "../lib/night.js";

export default scene({
  view: ({ text }) => (
    <Stage grain={false} style={{ color: ivory }}>
      <Skyline />
      <Trace id="guide" />
      <El ct="notice" style={{ ...fill, lineHeight: 1.13, whiteSpace: "nowrap" }}>
        <div style={{ ...abs, left: 178, top: 256, display: "flex", alignItems: "center", gap: 18 }}>
          <div style={{ color: signal, display: "flex" }}>
            <Bell size={62} />
          </div>
          <El ct="time" style={{ fontWeight: 500, letterSpacing: "-.045em", fontSize: 66 }}>
            {text.time}
          </El>
        </div>
        <El
          ct="look"
          style={{ ...abs, left: 166, top: 361, fontSize: 142, fontWeight: 500, letterSpacing: "-.069em", paddingRight: 28 }}
        >
          {text.look}
        </El>
      </El>
      <Beacon white />
    </Stage>
  ),
  motion(m) {
    m.tween("guide", { opacity: [1, 0] }, { at: 0.04, duration: 0.52, ease: "out" });
    m.tween("notice", { y: [30, 0] }, { at: 0.15, duration: 0.48, ease: "out" });
    m.tween("notice", { opacity: [0, 1] }, { at: 0.15, duration: 0.22, ease: "out" });
    m.enter("look", "maskUp", { at: 0.34, duration: 0.6, ease: "out", split: "words", stagger: 0.07 });
    m.tween("notice", { opacity: [1, 0], y: [0, -41] }, { at: 2.5, duration: 0.38, ease: "inOut", kind: "exit" });
    // Match the quadratic in Trace: at midpoint the forecast is (52.5, -100.25)
    // from the chord. The transit keeps moving while the prompt is on screen.
    m.formation([{ target: "point", x: -850, y: -331, bend: [52.5, -100.25] }], {
      at: 0.38,
      duration: 6.32,
      ease: "linear",
      allow: ["ease-linear"],
    });
    m.tween("halo", { scale: [0.39, 1.05] }, { at: 1.84, duration: 1.47, ease: "inOut" });
    m.tween("halo", { scale: [1.05, 0] }, { at: 3.31, duration: 3.35, ease: "inOut" });
  },
});
