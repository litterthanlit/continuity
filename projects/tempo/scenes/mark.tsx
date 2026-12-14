import { Device, framing, elapsed } from "../lib/edits.js";
import { El, scene, Stage } from "continuity";
import { Timer, countdown } from "../lib/timer.js";

export default scene({
  view(ctx) {
    const { text } = ctx;
    if (ctx.campaign) {
      const f = framing(ctx);
      return <Stage>
        <Device ctx={ctx} elapsed={elapsed(ctx)} steps={ctx.duration} />
        <div style={f.title}>
          <El ct="name" class="font-display" style={{ fontSize: f.font, letterSpacing: -8, lineHeight: 1.1 }}>{text.name}</El>
          <El ct="line" style={{ fontSize: ctx.landscape ? 62 : 54, letterSpacing: -2, lineHeight: 1.2, marginTop: 16 }}>{text.line}</El>
        </div>
      </Stage>;
    }
    return <Stage>
    <Timer elapsed={5} steps={4} />
    <div style={{ position: "absolute", top: 400, left: 142 }}>
      <El ct="name" class="font-display" style={{ fontSize: 182, letterSpacing: -12, lineHeight: 1.12 }}>{text.name}</El>
      <El ct="line" class="text-title" style={{ marginLeft: 9, marginTop: 16 }}>{text.line}</El>
    </div>
  </Stage>;
  },
  motion(m, ctx) {
    if (ctx.campaign) {
      const f = framing(ctx);
      const fast = ctx.duration === 3;
      countdown(m, ctx.duration);
      m.tween("body", { scale: [f.wide, f.scale], x: [0,f.dx], y: [0,f.dy] },
        { at: 0, duration: fast ? .65 : .9, ease: "inOut" });
      m.enter("name", "rise", { at: fast ? .45 : .7, ease: "out" });
      m.enter("line", "rise", { at: fast ? .72 : 1.05 });
      return;
    }
    countdown(m, 4);
    m.tween("body", { scale: [1.34, .94], x: [0, 342] }, { at: 0, duration: .9, ease: "inOut" });
    m.enter("name", "rise", { at: .7, ease: "out" });
    m.enter("line", "rise", { at: 1.1 });
  },
});
