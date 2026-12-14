import { Device } from "../lib/edits.js";
import { scene, Stage } from "continuity";
import { Timer } from "../lib/timer.js";

export default scene({
  view: ctx => ctx.campaign ? <Stage><Device ctx={ctx} elapsed={0} steps={1} /></Stage> : <Stage><Timer elapsed={0} steps={1} /></Stage>,
  motion(m, ctx) {
    if (ctx.campaign) {
      const zoom = ctx.landscape ? 3.35 : 2.06;
      m.tween("body", { scale: [zoom*1.12, zoom], x: ctx.landscape ? [-970,-1050] : [-232*zoom*1.12,-232*zoom], y: ctx.landscape ? [380,-285] : [64,0] },
        { at: 0, duration: 2.8, ease: "inOut" });
      m.tween("index", { rotate: [0,150] }, { at: "turn", duration: 50/30, ease: "linear", allow: ["ease-linear"] });
      return;
    }
    // Track the tip from noon to the lower right. Keep the display out of frame.
    m.tween("body", { scale: [3.8, 3.3], x: [-970, -1050], y: [386, -315] }, { at: 0, duration: 2.4, ease: "inOut" });
    m.tween("index", { rotate: [0, 150] }, { at: "turn", duration: 50 / 30, ease: "linear", allow: ["ease-linear"] });
  },
});
