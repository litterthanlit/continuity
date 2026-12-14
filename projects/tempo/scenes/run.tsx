import { scene, Stage } from "continuity";
import { Timer, countdown } from "../lib/timer.js";

export default scene({
  view: () => <Stage><Timer elapsed={0} steps={5} /></Stage>,
  motion(m, { direction }) {
    countdown(m, 5);
    const macro = direction?.profile === "material";
    const scale = macro ? 5.65 : 1.58;
    const x = macro ? 1288 : 0;
    const y = macro ? 198 : 0;
    m.tween("body", { scale: [scale, scale * .96], x: [x, x * .96], y: [y, y * .96] }, { at: 0, duration: 1.5, ease: "out" });
    m.tween("body", { scale: [scale * .96, 1.38], x: [x * .96, 0], y: [y * .96, 0] }, { at: 1.5, duration: 2, ease: "inOut" });
    m.tween("body", { scale: [1.38, 1.34] }, { at: 3.5, duration: 1.5, ease: "inOut" });
  },
});
