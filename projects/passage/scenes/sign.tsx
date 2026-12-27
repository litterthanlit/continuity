import { Stage, scene } from "continuity";
import { Lockup } from "../lib/lockup.js";
import { fire } from "../lib/instruments.js";

export default scene({
  view: ({ text }) => (
    <Stage grain={0.025} style={{ background: fire }}>
      <Lockup name={text.name} line={text.call} end />
    </Stage>
  ),
  motion(m) {
    m.tween("mark", { x: [436, 0], rotate: [32, 0] }, { at: 0, duration: 0.57, ease: "inOut" });
    m.orbit("satellite", { radius: [177, 66], phase: 144, sweep: 180, at: 0, duration: 2.92, ease: "inOut" });
    m.camera({ scale: [1, 1.027] }, { at: 0.64, duration: 2.36, ease: "inOut" });
    m.enter("name", "maskUp", { at: 0.33, split: "chars", stagger: 0.02, duration: 0.46, ease: "out" });
    m.enter("call", "maskUp", { split: "lines", at: 0.63, duration: 0.5, ease: "out" });
  },
});
