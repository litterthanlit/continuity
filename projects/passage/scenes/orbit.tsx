import { Connection, El, Stage, scene } from "continuity";
import { Dial, Instrument, instruments, paper, ink } from "../lib/instruments.js";

const dusk = "#393d42",
  grey = "#585a56",
  wireDark = "#868782",
  wireLight = "#aaa79f";
export default scene({
  view: ({ text, direction }) => {
    const night = direction?.profile === "cinematic";
    return (
      <Stage grain={false} style={{ background: night ? dusk : paper, color: night ? paper : ink }}>
        {instruments.map(([id], i) => (
          <Connection
            key={id}
            ct={id + "-wire"}
            from="dial"
            to={id}
            stroke={night ? wireDark : wireLight}
            strokeWidth={2.5}
            bend={(1 - i) * 0.12}
          />
        ))}
        <div style={{ position: "absolute", top: 540, left: 960 }}>
          <El ct="face" style={{ position: "absolute", zIndex: 250 }}>
            <Dial text={text} />
          </El>
          {instruments.map(([id, label, value], i) => (
            <div key={id}>
              <El ct={id} style={{ position: "absolute", left: -96, top: -96, width: 192, height: 192 }}>
                <Instrument kind={id} />
              </El>
              <El
                ct={id + "-copy"}
                style={{
                  position: "absolute",
                  left: 328,
                  top: (i - 1) * 264 - 90,
                  padding: 16,
                  whiteSpace: "nowrap",
                  lineHeight: 1.13,
                }}
              >
                <El ct={label} style={{ fontSize: 51, color: night ? paper : grey, letterSpacing: "-.03em" }}>
                  {text[label]}
                </El>
                <El ct={value} style={{ fontSize: 76, fontWeight: 500, letterSpacing: "-.057em" }}>
                  {text[value]}
                </El>
              </El>
            </div>
          ))}
        </div>
      </Stage>
    );
  },
  motion(m, { direction }) {
    const night = direction?.profile === "cinematic";
    const ids = instruments.map(([id]) => id);
    m.tween("face", { scale: [night ? 0.6 : 1.146, 0.76] }, { at: 0, duration: 0.85, ease: "out" });
    m.tween("ticks", { rotate: [-374.6, 0] }, { at: 0, duration: 3.55, ease: "out" });
    m.tween("face", { x: [0, -384], scale: [0.76, 1] }, { at: "dock", duration: 0.95, ease: "inOut" });
    m.tween(["when", "time", "place"], { clipRight: [100, 0] }, { at: 0.28, stagger: 0.07, duration: 0.55, ease: "out" });
    m.orbit(ids, {
      radius: [night ? 568 : 680, 394],
      phase: night ? 160 : 90,
      sweep: night ? 140 : 210,
      depth: 0.18,
      stack: 110,
      duration: 2.5,
      ease: "out",
    });
    m.formation(
      ids.map((target, i) => ({
        target,
        x: 192,
        y: (i - 1) * 264,
        scale: 1,
        bend: [0, [-38, 0, 212][i]],
      })),
      { at: "dock", duration: 0.94, stagger: 0.032, ease: "inOut" },
    );
    m.tween(
      ids.map((id) => id + "-wire"),
      { draw: [0, 1] },
      { at: 0.25, stagger: 0.05, duration: 0.58, ease: "out" },
    );
    m.tween(
      ids.map((id) => id + "-copy"),
      { clipRight: [100, 0] },
      { at: 3.23, stagger: 0.08, duration: 0.5, ease: "out", kind: "enter" },
    );
    m.camera({ scale: [1, 1.024] }, { at: "read", duration: 1.9, ease: "out" });
    // The clock opens past all four corners. Counter-scale its numerals to land
    // on the next shot at 225.6px with the same letter spacing and baseline.
    m.tween(
      ["place", "when", ...ids.flatMap((id) => [id + "-copy", id + "-wire"])],
      { opacity: [1, 0] },
      { at: 5.37, duration: 0.2, stagger: 0, ease: "inOut" },
    );
    m.tween("ticks", { opacity: [1, 0] }, { at: 5.7, duration: 0.27, ease: "inOut" });
    const push = { at: "focus", duration: 0.49, ease: "inOut" } as const;
    m.tween("face", { scale: [1, 1.62], x: [-384, 0], y: [0, -155] }, push);
    m.tween("dial", { scale: [1, 2.12] }, push);
    m.tween("time", { scale: [1, 1 / 2.12] }, push);
  },
});
