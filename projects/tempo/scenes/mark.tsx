import { El, scene, Stage } from "continuity";
import { Timer, countdown } from "../lib/timer.js";

export default scene({
  view: ({ text }) => <Stage>
    <Timer elapsed={5} steps={4} />
    <div style={{ position: "absolute", top: 400, left: 142 }}>
      <El ct="name" class="font-display" style={{ fontSize: 182, letterSpacing: -12, lineHeight: 1.12 }}>{text.name}</El>
      <El ct="line" class="text-title" style={{ marginLeft: 9, marginTop: 16 }}>{text.line}</El>
    </div>
  </Stage>,
  motion(m) {
    countdown(m, 4);
    m.tween("body", { scale: [1.34, .94], x: [0, 342] }, { at: 0, duration: .9, ease: "inOut" });
    m.enter("name", "rise", { at: .7, ease: "out" });
    m.enter("line", "rise", { at: 1.1 });
  },
});
