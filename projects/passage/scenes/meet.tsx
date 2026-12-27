import { El, Stage, scene } from "continuity";
import { paper } from "../lib/instruments.js";
import { Lockup } from "../lib/lockup.js";
import { night } from "../lib/sky.js";

export default scene({
  view: ({ text }) => (
    <Stage grain={false} style={{ background: night }}>
      <El ct="paper" style={{ position: "absolute", inset: 0, background: paper }} />
      <Lockup name={text.name} line={text.job} />
    </Stage>
  ),
  motion(m) {
    m.tween("mark", { x: [832, 0], y: [-37, 0], scale: [0.8, 1], rotate: [42, 0] }, { at: 0, duration: 0.74, ease: "inOut" });
    m.orbit("satellite", { radius: [177, 66], phase: 146, sweep: 147.3, at: 0, duration: 2.5, ease: "out" });
    m.enter("name", "maskUp", { at: 0.52, split: "chars", stagger: 0.028, duration: 0.57, ease: "out" });
    m.enter("job", "maskUp", { split: "lines", at: 0.81, duration: 0.56, ease: "out" });
    m.tween(["job", "name"], { y: [0, 48], opacity: [1, 0] }, { at: 2.36, duration: 0.26, stagger: 0.055, ease: "inOut" });
    m.tween("mark", { x: [0, 436], scale: [1, 3.8], rotate: [0, 29] }, { at: "through", duration: 0.5, ease: "inOut" });
    // At 10s the planet is the size of the clock. The small point is at
    // the same polar angle as the first orange dial indicator.
    m.tween(["back", "front"], { opacity: [1, 0] }, { at: 2.55, duration: 0.32, stagger: 0, ease: "inOut" });
    m.tween(["paper", "eclipse", "hot"], { opacity: [0, 1] }, { at: 2.61, duration: 0.37, stagger: 0, ease: "inOut" });
    m.tween("bead", { scale: [1, 0.143] }, { at: 2.55, duration: 0.435, ease: "inOut" });
  },
});
