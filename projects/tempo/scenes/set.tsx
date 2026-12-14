import { scene, Stage } from "continuity";
import { Timer } from "../lib/timer.js";

export default scene({
  view: () => <Stage><Timer elapsed={0} steps={1} /></Stage>,
  motion(m) {
    // Track the tip from noon to the lower right. Keep the display out of frame.
    m.tween("body", { scale: [3.8, 3.3], x: [-970, -1050], y: [386, -315] }, { at: 0, duration: 2.4, ease: "inOut" });
    m.tween("index", { rotate: [0, 150] }, { at: "turn", duration: 50 / 30, ease: "linear", allow: ["ease-linear"] });
  },
});
