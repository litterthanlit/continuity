import { scene, Stage } from "continuity";
import { Device, framing, elapsed } from "../lib/edits.js";
import { countdown } from "../lib/timer.js";

export default scene({
  view: ctx => <Stage><Device ctx={ctx} elapsed={elapsed(ctx)} steps={ctx.duration} /></Stage>,
  motion(m, ctx) {
    countdown(m, ctx.duration);
    const { wide } = framing(ctx);
    const zoom = ctx.landscape ? 3.7 : 2.45;
    m.tween("body", { scale: [zoom,wide], x: [228*zoom,0], y: [35*zoom,0] },
      { at: 0, duration: ctx.duration, ease: "inOut" });
  },
});
