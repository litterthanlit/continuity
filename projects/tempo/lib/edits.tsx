import { El, Stage, scene, type SceneContext } from "continuity";
import { Timer, countdown } from "./timer.js";

// Keep one stage-space pivot on the master and every cut. A portrait feed
// reserves the lower caption area and right rail even during the final hold.
export function framing(ctx: SceneContext) {
  const { height, campaign, landscape, square } = ctx;
  const safe = campaign!.safe;
  const wide = Math.min(safe.width / 1040, 1.34);
  const titleY = safe.cy - (square ? 390 : height * .28);
  const objectY = landscape ? safe.cy : safe.cy + (square ? 132 : height * .13);
  return {
    left: safe.cx - 960, top: safe.cy - 540, wide,
    scale: landscape ? .94 : wide,
    dx: landscape ? 342 : 0, dy: objectY - safe.cy,
    title: { position: "absolute", left: landscape ? safe.left + 24 : safe.left, top: landscape ? 405 : titleY,
      width: landscape ? 645 : safe.width, textAlign: landscape ? "left" : "center",
      display: "flex", flexDirection: "column", alignItems: landscape ? "flex-start" : "center" } as const,
    font: landscape ? 182 : square ? 126 : 148,
  };
}

export function Device({ ctx, elapsed, steps }: { ctx: SceneContext; elapsed: number; steps: number }) {
  const { left, top } = framing(ctx);
  return <div style={{ position: "absolute", left, top }}>
    <Timer paused={ctx.id === "pause"} elapsed={elapsed} steps={steps} />
  </div>;
}

export function elapsed(ctx: SceneContext) {
  const c = ctx.campaign!;
  // The long cut starts after four seconds at rest, then pauses from 12 to 16.
  return c.start - (c.seconds === 30 ? (c.start >= 16 ? 11 : 7) : c.seconds === 15 ? 3 : 0);
}

export const cue = scene({
  view(ctx) {
    const f = framing(ctx);
    const rest = ctx.id === "meet";
    return <Stage>
      <Device ctx={ctx} elapsed={rest ? 1500 : elapsed(ctx)} steps={ctx.id === "resume" ? 4 : 1} />
      <div style={{ ...f.title, top: f.title.top + (ctx.landscape ? 58 : 60) }}>
        <El ct="cue" class="font-display" style={{ fontSize: ctx.landscape ? 92 : 98, letterSpacing: -4, lineHeight: 1.12 }}>{ctx.text.cue}</El>
      </div>
    </Stage>;
  },
  motion(m, ctx) {
    const f = framing(ctx);
    const rest = ctx.id === "meet";
    if (!rest) countdown(m, ctx.id === "resume" ? 4 : 1);
    m.enter("cue", "rise", { at: rest ? .23 : .68 });
    m.tween("body", { x: [rest ? f.dx : 0, f.dx], y: [rest ? f.dy : 0, f.dy],
      scale: [rest ? f.scale * .86 : f.wide, f.scale] }, { at: 0, duration: rest ? 2 : .8, ease: "inOut" });
    if (!rest) m.tween("body", { x: [f.dx,0], y: [f.dy,0], scale: [f.scale, f.wide] }, { at: 3.2, duration: .8, ease: "inOut" });
    m.exit("cue", "fadeOut", { at: 3.02 });
  },
});
