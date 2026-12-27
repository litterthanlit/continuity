import { El, scene, Stage } from "continuity";

const blue = "var(--color-canvas)";
const paper = "var(--color-fg)";
const yellow = "var(--color-accent)";
const navy = "#080d28";
const abs = { position: "absolute" } as const;
const fill = { ...abs, inset: 0 };
const word = { ...abs, fontWeight: 500, letterSpacing: "-.055em", lineHeight: 1.15, whiteSpace: "nowrap" } as const;
const figure = { ...abs, textAlign: "center", fontSize: 594, fontWeight: 600, fontVariantNumeric: "tabular-nums",
  lineHeight: "560px", width: 420, height: 560, top: -5 } as const;
const turns = ["3", "5", "6", "7", "8"];

function Signal() {
  return (
    <svg data-layout-ignore width="100%" height="100%" viewBox="0 0 120 96" fill="currentColor">
      <path d="M1 4h25l34 63L94 4h25L70 93H50Z"/>
      <path d="M37 4h22l10 18L58 43Z"/>
      <circle cx="76" cy="12" r="8"/>
    </svg>
  );
}

function Arrow({ size }: { size: number }) {
  return (
    <svg data-layout-ignore width={size} height={size} viewBox="0 0 100 100" fill="currentColor">
      <path d="M6 41h55L34 14 47 1l49 49-49 49-13-13 27-27H6Z" />
    </svg>
  );
}

// Each leaf hinges at the central slit. Its front carries the outgoing upper
// half. After passing edge-on, its reverse completes the incoming lower half.
function Leaves({ paperInk }: { paperInk: string }) {
  const panel = "#161b36";
  return (
    <div data-layout-ignore aria-hidden="true" style={{ ...abs, left: 428, width: 420, top: 0, height: 560 }}>
      {turns.slice(1).map((next, i) => (
        <El key={i} ct={"turn" + i} style={{ ...fill, color: paperInk, perspective: "1080px" }}>
          {[false, true].map((bottom) => {
            const half = {
              ...abs, top: bottom ? 280 : 0, height: 280, width: 420, overflow: "hidden", background: panel,
              transformOrigin: bottom ? "50% 0" : "50% 100%",
            } as const;
            const glyph = { ...figure, top: bottom ? -285 : -5 };
            return <div key={String(bottom)} style={half}>
              <div style={glyph}>{bottom ? turns[i] : next}</div>
            </div>;
          })}
          {[false, true].map((bottom) => (
            <El key={String(bottom)} ct={(bottom ? "back" : "front") + i} style={{
              ...abs, top: bottom ? 280 : 0, height: 280, width: 420, overflow: "hidden", background: panel,
              transformOrigin: bottom ? "50% 0" : "50% 100%",
            }}>
              <div style={{ ...figure, top: bottom ? -285 : -5 }}>{bottom ? next : turns[i]}</div>
              <El ct={(bottom ? "lit" : "dim") + i} style={{ ...fill, background: "black" }} />
            </El>
          ))}
        </El>
      ))}
    </div>
  );
}

function Board({ editorial, before, after }: { editorial: boolean; before: string; after: string }) {
  const plate = "#161b36", shadow = "#020416", hinge = "#545974";
  const ink = editorial ? yellow : paper;
  return (
    <El ct="board" style={{ ...abs, left: 92, top: editorial ? 852 : 828, width: 848, height: 560, color: ink }}>
      {[0, 428].map((left) => (
        <div key={left} style={{ ...abs, left, width: 420, height: 560, borderRadius: 16, background: plate, borderTop: "3px solid "+hinge, borderBottom: "7px solid "+shadow }} />
      ))}
      {/* The mechanical seam and moving leaf intentionally cover the numeral at the hinge. */}
      {[before, after].map((value, i) => (
        <El key={value} ct={i ? "after" : "before"} style={fill}>
          <div data-layout-allow-occlusion style={{ ...figure, left: 0 }}>{value[0]}</div>
          <div data-layout-allow-occlusion style={{ ...figure, left: 428 }}>{value[1]}</div>
        </El>
      ))}
      <Leaves paperInk={ink} />
      {[0, 428].map((left) => (
        <div key={left} style={{ ...abs, left, width: 420, height: 560 }}>
          <div style={{ ...abs, top: 280, width: 420, height: 280, background: "rgba(0,0,20,.075)" }} />
          <div style={{ ...abs, top: 276, width: 420, height: 9, background: shadow, borderBottom: "2px solid "+hinge }} />
          {[0, 402].map((x) => (
            <div key={x} style={{ ...abs, top: 246, left: x, width: 18, height: 68, background: shadow }}>
              <div style={{ ...abs, top: 8, width: 16, height: 52, borderRadius: 8, background: hinge, borderBottom: "19px solid "+navy, borderTop: "7px solid "+paper }} />
            </div>
          ))}
        </div>
      ))}
    </El>
  );
}

export default scene({
  view: ({ text, direction }) => {
    const editorial = direction?.profile === "editorial";
    const ink = editorial ? navy : paper;
    return (
      <Stage grain={0.024} style={{ background: editorial ? paper : blue, color: ink }}>
        <El ct="poster" style={fill}>
          <El ct="track" style={{ ...abs, left: 92, top: editorial ? 639 : 309, width: 848, height: 60, color: editorial ? blue : yellow }}>
            <div style={{ ...abs, top: 27, height: 6, width: 848, background: "currentColor" }} />
            {[0, 1, 2, 3, 4, 5].map(i => (
              <div key={i} style={{ ...abs, top: 18, left: i * 164, height: 24, width: 24, background: "currentColor", borderRadius: "50%" }} />
            ))}
            <El ct="car" style={{ ...abs, left: 0, top: -10, width: 80, height: 80, borderRadius: "50%", background: "currentColor" }}>
              <div style={{ ...abs, left: 18, top: 18, color: editorial ? paper : blue }}><Arrow size={44} /></div>
            </El>
          </El>
          <El ct="train" style={{ ...word, left: 90, top: editorial ? 482 : 389, fontSize: editorial ? 89 : 139 }}>{text.train}</El>
          <El ct="time" style={{ ...word, left: 90, top: editorial ? 238 : 569, fontSize: editorial ? 196 : 97, fontVariantNumeric: "tabular-nums" }}>{text.time}</El>
          <El ct="rule" style={{ ...abs, left: 92, top: 706, width: 848, height: 3, background: ink }} />
          <El ct="label" style={{ ...word, left: 92, top: editorial ? 735 : 730, fontSize: 66 }}>{text.label}</El>
          <El ct="alert" style={{ ...abs, left: 92, top: editorial ? 720 : 709, width: 848, height: editorial ? 132 : 112,
            background: editorial ? blue : yellow, color: editorial ? paper : navy }}>
            <El ct="change" style={{ ...word, left: 28, top: editorial ? 21 : 12, fontSize: 73 }}>{text.change}</El>
            <div style={{ ...abs, top: editorial ? 27 : 17, right: 24 }}><Arrow size={78} /></div>
          </El>
          <Board editorial={editorial} before={text.before} after={text.after} />
          <El ct="way" style={{ ...abs, left: 92, top: editorial ? 1440 : 1418, height: 126, width: 848, color: editorial ? blue : yellow }}>
            <div style={{ ...abs, width: 786, height: 22, top: 52, background: "currentColor" }} />
            <div style={{ ...abs, right: 0 }}><Arrow size={126} /></div>
          </El>
        </El>
        <El ct="finish" style={{ ...fill, background: editorial ? navy : yellow, color: editorial ? paper : blue }}>
          <El ct="mark" style={{ ...abs, top: editorial ? 475 : 528, left: editorial ? 95 : 343,
            width: editorial ? 198 : 360, height: editorial ? 159 : 288, color: editorial ? yellow : blue }}><Signal /></El>
          <El ct="name" style={{ ...word, left: editorial ? 82 : 94, top: editorial ? 690 : 825, width: 844,
            fontSize: editorial ? 400 : 330, textAlign: editorial ? "left" : "center", letterSpacing: "-.085em" }}>{text.name}</El>
          <El ct="call" style={{ ...word, left: 98, width: 838, top: editorial ? 1190 : 1240, fontSize: 76,
            textAlign: editorial ? "left" : "center", letterSpacing: "-.045em" }}>{text.call}</El>
        </El>
      </Stage>
    );
  },
  motion: (m, { direction }) => {
    const editorial = direction?.profile === "editorial";
    const snap = { duration: "snap", ease: "steep" } as const;
    m.enter(editorial ? "train" : "time", "wipeRight", { at: 0.1, ...snap });
    m.enter("label", "wipeRight", { at: 0.27, ...snap });
    m.tween("rule", { clipRight: [100, 0] }, { at: 0.32, ...snap });
    m.tween("board", { y: [editorial ? 54 : 118, 0], clipBottom: [100, 0] }, { at: 0, duration: 0.6, ease: "steep" });
    // The dot follows the route at timetable speed until the service update.
    m.tween("car", { x: [-26, 521] }, { at: 0, duration: 3.8, ease: "linear", allow: ["ease-linear"] });
    m.tween("car", { x: [521, 792] }, { at: "action", duration: 2.8, ease: "inOut" });
    if (!editorial) {
      m.tween("poster", { scale: [0.94, 1] }, { at: 0, duration: 3.7, ease: "out" });
      m.tween("poster", { scale: [1, 1.024], y: [0, -22] }, { at: "action-0.3", duration: 0.6, ease: "steep" });
      m.tween("poster", { scale: [1.024, 1], y: [-22, 0] }, { at: 4.93, duration: 1.4, ease: "inOut" });
    }
    m.tween("label", { opacity: [1, 0] }, { at: "action", duration: 0 });
    m.tween("alert", { opacity: [0, 1] }, { at: "action", duration: 0 });
    m.tween("alert", { clipRight: [100, 0] }, { at: "action", ...snap });
    m.tween("before", { opacity: [1, 0] }, { at: "result", duration: 0 });
    m.tween("after", { opacity: [0, 1] }, { at: "result", duration: 0 });
    for (let i = 0; i < turns.length - 1; i++) {
      const t = 4 + i * 0.2;
      m.tween("turn" + i, { opacity: [0, 1] }, { at: t, duration: 0 });
      m.tween("turn" + i, { opacity: [1, 0] }, { at: t + 0.2, duration: 0 });
      m.tween("front" + i, { rotateX: [0, -90] }, { at: t, duration: 0.1, ease: "linear" });
      m.tween("back" + i, { rotateX: [90, 0] }, { at: t + 0.1, duration: 0.1, ease: "linear" });
      m.tween("dim" + i, { opacity: [0, 0.55] }, { at: t, duration: 0.1, ease: "linear" });
      m.tween("lit" + i, { opacity: [0.55, 0] }, { at: t + 0.1, duration: 0.1, ease: "linear" });
    }
    m.tween("way", { clipRight: [100, 0] }, { at: "payoff-0.55", duration: 0.6, ease: "steep" });
    m.tween("way", { x: [-24, 16] }, { at: "payoff-0.3", duration: 1.9, ease: "out" });
    m.tween("poster", { opacity: [1, 0] }, { at: "lockup+0.3", duration: 0 });
    m.tween("finish", { opacity: [0, 1] }, { at: "lockup-0.3", duration: 0 });
    m.tween("finish", editorial ? { clipRight: [100, 0] } : { clipTop: [100, 0] }, { at: "lockup-0.3", duration: 0.6, ease: "steep" });
    m.tween("mark", { y: [54, 0], clipBottom: [100, 0] }, { at: 9, ...snap });
    m.tween("name", { opacity: [0, 1] }, { at: 9.3, duration: 0 });
    m.tween("call", { opacity: [0, 1] }, { at: 9.65, duration: 0 });
    // The full-width word needs a longer reveal than the platform label.
    m.enter("name", "wipeRight", { at: 9.3, duration: "slow", ease: "inOut" });
    m.enter("call", "wipeRight", { at: 9.65, duration: "slow", ease: "inOut" });
    m.tween("mark", { scale: [1, 1.045] }, { at: "read", duration: 1.8, ease: "out" });
  },
});
