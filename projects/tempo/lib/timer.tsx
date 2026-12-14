import { El, type MotionBuilder } from "continuity";

// The camera plate is 12 × 7 cm at 100 stage pixels per cm. The screen and
// index share its coordinate system even during the macro pullback.
// Each segment has mitred ends and a narrow unlit junction.
const horizontal = "M 5 0 L 9 -3.5 H 41 L 45 0 L 41 3.5 H 9 Z";
const vertical = "M 0 5 L 3.5 9 V 33 L 0 37 L -3.5 33 V 9 Z";
const segments = [
  [horizontal, 0, 4], [vertical, 46, 4], [vertical, 46, 46],
  [horizontal, 0, 88], [vertical, 4, 46], [vertical, 4, 4], [horizontal, 0, 46],
] as const;
const glyphs = ["012345", "12", "01643", "01623", "5612", "05623", "056234", "012", "0123456", "012356"];

function Display({ seconds }: { seconds: number }) {
  const digits = [Math.floor(seconds / 600), Math.floor(seconds / 60) % 10, Math.floor(seconds % 60 / 10), seconds % 10];
  return <svg viewBox="0 0 310 100" width="310" height="100">
    {digits.map((digit, i) => <g key={i} transform={`translate(${[8, 77, 183, 252][i]} 4)`}>
      {segments.map(([d, x, y], j) => <path key={j} d={d} transform={`translate(${x} ${y})`} fill="currentColor"
        opacity={glyphs[digit].includes(String(j)) ? 1 : 0.045} />)}
    </g>)}
    <path d="M155 30v10m0 22v10" stroke="currentColor" strokeWidth="10" />
  </svg>;
}

export function Timer({ elapsed, steps, paused }: { elapsed: number; steps: number; paused?: boolean }) {
  return (
    <El ct="body" data-ct-ui="" data-layout-allow-overflow="" style={{ position: "absolute", left: 360, top: 190, width: 1200, height: 700 }}>
      <div style={{ position: "absolute", inset: "100px 107px 90px", borderRadius: 42,
        boxShadow: "4px 8px 8px rgb(23 20 12 / 36%), 18px 34px 32px rgb(30 22 11 / 23%), 32px 72px 92px rgb(30 25 14 / 18%)" }} />
      <div style={{ position: "absolute", inset: 0, background: "url(assets/body.png) center / contain no-repeat" }} />
      <El ct="index" style={{ position: "absolute", left: 682, top: 200, width: 300, height: 300 }}>
        <El ct="pointer" class="bg-accent" style={{ position: "absolute", top: 4, left: 144, width: 12, height: 57, borderRadius: 3,
          boxShadow: "inset 1px 2px 3px rgb(60 12 0 / 50%), 0 1px 2px rgb(255 255 255 / 70%)" }} />
      </El>
      {paused && <div style={{ position: "absolute", left: 187, top: 304, width: 14, height: 22, borderInline: "5px solid rgb(255 104 48)" }} />}
      {paused && <div style={{ position: "absolute", left: 414, top: 450, width: 167, height: 107, borderRadius: 13, boxShadow: "inset 4px 8px 14px rgb(68 14 0 / 47%)" }} />}
      {Array.from({ length: steps }, (_, i) =>
        <El key={i} ct={"read" + i} data-layout-allow-overlap="" data-layout-allow-occlusion=""
          style={{ position: "absolute", left: 217, top: 265, color: "rgb(255 104 48)" }}>
          <Display seconds={1500 - elapsed - i} />
        </El>
      )}
    </El>
  );
}

export function countdown(m: MotionBuilder, steps: number) {
  m.tween("index", { rotate: [150, 150] }, { at: 0, duration: 0.1 });
  for (let i = 1; i < steps; i++) {
    // Change the whole display between adjacent output frames.
    const options = { at: i - 1 / 30, duration: 1 / 30, ease: "linear" } as const;
    m.tween("read" + (i - 1), { opacity: [1, 0] }, options);
    m.tween("read" + i, { opacity: [0, 1] }, options);
  }
}
