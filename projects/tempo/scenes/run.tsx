import { Device, framing } from "../lib/edits.js";
import { scene, Stage } from "continuity";
import { Timer, countdown } from "../lib/timer.js";

export default scene({
  view: ctx => ctx.campaign ? <Stage><Device ctx={ctx} elapsed={0} steps={ctx.duration} /></Stage> : <Stage><Timer elapsed={0} steps={5} /></Stage>,
  motion(m, ctx) {
    const { direction } = ctx;
    if (ctx.campaign) {
      countdown(m, ctx.duration);
      const { wide } = framing(ctx);
      const zoom = ctx.landscape ? 4.86 : ctx.aspect === "9:16" ? 2.47 : 2.65;
      const hold = ctx.duration === 3 ? 1 : 1.5;
      m.tween("body", { scale: [zoom,zoom*.97], x: [228*zoom,228*zoom*.97], y: [35*zoom,35*zoom*.97] },
        { at: 0, duration: hold, ease: "out" });
      m.tween("body", { scale: [zoom*.97, wide], x: [228*zoom*.97,0], y: [35*zoom*.97,0] },
        { at: hold, duration: ctx.duration - hold, ease: "inOut" });
      return;
    }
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
