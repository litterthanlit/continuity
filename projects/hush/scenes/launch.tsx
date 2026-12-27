import { El, scene, Stage, type MotionBuilder } from "continuity";

const abs = { position: "absolute" } as const;
const fill = { ...abs, inset: 0 } as const;
const signal = "#ff5730";
const ink = "#161714";
const bone = "#f4f3ec";

// These fixed surface finishes share the same upper-left softbox.
// litt-allow: litt-gradient (graphite desk)
const desk = "radial-gradient(ellipse at 18% 0%, #474743, #272727 43%, #131414 85%)";
// litt-allow: litt-gradient (braided cable jacket)
const rubber = "linear-gradient(90deg, #0d0e0e, #454543 29%, #171817 62%, #090a0a 91%, #181918)";
// litt-allow: litt-gradient (radial interior of the drilled holes)
const holes = "radial-gradient(circle at center, #141514 2.8px, #434243 3.2px, #fff 4.1px, transparent 4.8px) 0 0 / 14px 14px";
// litt-allow: litt-gradient (white anodised aluminum front plate)
const aluminium = "linear-gradient(150deg,#fffef7,#e9e9e2 40%,#d1d1cb 100%)";
// litt-allow: litt-gradient (dark optical glass with softbox reflection)
const glass = "linear-gradient(140deg, #232521, #181a18 42%, #070a0a 80%)";
// litt-allow: litt-gradient (polished, circular chamfer)
const chamfer = "conic-gradient(from 25deg,#f3f3ec,#7f7d75,#edece3,#fffef8,#a6a69e,#56564e,#eaeadd,#f3f3ec)";
// litt-allow: litt-gradient (graphite key with a gently dished center)
const cap = "radial-gradient(ellipse at 40% 35%,#1d1e1e,#252626 46%,#3b3c3b 86%,#424341)";
// litt-allow: litt-gradient (rubberized rim of key)
const edge = "linear-gradient(140deg,#686a68, #262726 32%,#0d0e0e 83%,#272724)";

function Brand({ size }: { size: number }) {
  // A cut in a pair of solid rails turns an H into a muted signal.
  return <svg viewBox="0 0 100 100" width={size} height={size} fill="currentColor">
    <path d="M5 6H27V40H43V60H27V94H5ZM95 6H73V40H57V60H73V94H95Z" />
    <path d="M45 6H55V94H45Z" transform="rotate(19 50 50)" stroke={ink} strokeWidth="7" paint-order="stroke" />
  </svg>;
}

function Cable() {
  const jacket = { ...abs, background: rubber, boxShadow: "14px 15px 19px #0006" };
  return <div style={{ ...abs, width: 90, left: 335, top: -780, height: 790, transform: "translateZ(-26px)" }}>
    <div style={{ ...jacket, left: 29, width: 32, height: "100%" }} />
    <div style={{ ...jacket, left: 21, width: 48, bottom: 42, height: 66, borderRadius: 9 }}>
      {[9, 21, 33].map(top => <div key={top} style={{ ...abs, top, width: "100%", height: 5, background: "rgb(0 0 0 / 53%)", boxShadow: "0 1px 0 #fff2" }} />)}
    </div>
    <div style={{ ...jacket, left: 10, width: 70, bottom: 0, height: 58, borderRadius: 12, boxShadow: "inset 0 2px 3px #fff3, 10px 12px 12px #0007" }} />
  </div>;
}

const slot = { ...abs, left: 79, top: 30, width: 245, fontSize: 64, lineHeight: "76px", fontWeight: 500, letterSpacing: "-.055em", color: bone };

function Display({ live, muted }: { live: string; muted: string }) {
  const dots = Array.from({ length: 19 }, (_, i) =>
    <rect key={i} x={i * 15 + 1} y={2} width={10} height={58} rx={2} />);
  const lamp = { ...abs, left: 33, top: 56, width: 24, height: 24, borderRadius: "50%" };
  return <div style={{
    ...abs, left: 48, top: 46, width: 664, height: 136, background: glass, borderRadius: 23,
    boxShadow: "inset 2px 3px 4px #000e, inset 0 0 0 5px #0006, 0 0 0 4px #131412, 0 3px 1px 4px #fffd, 0 -2px 1px 4px #73746f",
  }}>
    <div style={{ ...lamp, background: bone, boxShadow: "0 0 16px #fcfaee75" }} />
    <El ct="led" style={{ ...lamp, background: signal, boxShadow: "0 0 8px #fc3517, 0 0 30px #fc3517cd" }} />
    <El ct="live" style={slot}>{live}</El>
    <El ct="muted" style={slot}>{muted}</El>
    <div style={{ ...abs, width: 282, height: 62, top: 37, right: 38 }}>
      <svg width={282} height={62} fill="#30312f">{dots}</svg>
      <El ct="meter" style={fill}>
        <svg width={282} height={62} fill={bone}>{dots}</svg>
      </El>
    </div>
  </div>;
}

function Key() {
  return <div style={{
    ...abs, left: 150, top: 223, width: 460, height: 460, borderRadius: "50%", background: chamfer,
    boxShadow: "-2px -3px 2px #15160e35, 1px 3px 2px #fff9",
  }}>
    <div style={{ ...abs, inset: 5, borderRadius: "50%", background: ink, boxShadow: "inset -4px -6px 6px #ffffff38" }} />
    <El ct="ring" style={{
      ...abs, inset: 9, borderRadius: "50%", border: "6px solid " + signal,
      boxShadow: "0 0 10px #ff4d13cc, 0 0 36px #ff4d13aa, inset 0 0 18px #ff4d13cc",
    }} />
    <El ct="pad" style={{ ...abs, inset: 25, borderRadius: "50%", transformStyle: "preserve-3d" }}>
      <div style={{ ...fill, background: ink, borderRadius: "50%", boxShadow: "1px 12px 5px #0008" }} />
      <div style={{ ...fill, bottom: 5, borderRadius: "50%", background: edge, boxShadow: "inset 1px 2px 3px #ffffff4d" }}>
        <div style={{
          ...abs, inset: 7, borderRadius: "50%", background: cap,
          boxShadow: "inset -1px -1px 1px #ffffff10, inset 2px 3px 7px #07070635, 0 0 0 1px #1415145e",
        }}>
          <div style={{ ...abs, left: 102, top: 100, width: 192, height: 192 }}>
            <svg width={192} height={192} viewBox="0 0 192 192" fill="none" stroke={bone} stroke-width={12} stroke-linecap="round">
              <rect x={68} y={19} width={56} height={96} rx={28} />
              <path d="M39 86a57 57 0 0 0 114 0M96 143v31M68 174h56"/>
            </svg>
            <El ct="strike" style={fill}>
              <svg width={192} height={192} viewBox="0 0 192 192" fill="none" stroke-linecap="round">
                <path d="M24 24L168 168" stroke="#232424" stroke-width={32} />
                <path d="M24 24L168 168" stroke={signal} stroke-width={14} />
              </svg>
            </El>
          </div>
        </div>
      </div>
    </El>
  </div>;
}

function Device({ live, muted }: { live: string; muted: string }) {
  const slab = { ...fill, borderRadius: 68 };
  return <div style={{ ...fill, perspective: 4000, transformStyle: "preserve-3d" }}>
    <El ct="unit" data-ct-ui="" data-layout-allow-overflow="" style={{
      ...abs, left: 580, top: 160, width: 760, height: 760, transformStyle: "preserve-3d",
    }}>
      <Cable />
      <div style={{ ...slab, transform: "translateZ(-50px)", background: ink,
        boxShadow: "3px 7px 8px #000b, 16px 27px 26px #0009, 46px 74px 77px #0009" }} />
      {Array.from({ length: 13 }, (_, n) =>
        <div key={n} style={{
          ...slab, background: n === 3 ? ink : n < 3 ? "rgb(132 132 126)" : "rgb(185 184 178)", transform: "translateZ(" + (4 * n - 48) + "px)",
        }} />)}
      <div style={{
        ...slab, background: aluminium, transform: "translateZ(1px)", color: ink,
        boxShadow: "inset 1px 2px 2px white, inset 2px 4px 4px #ffffffaf, inset -2px -4px 5px #14141262, inset 0 0 0 6px #fff5",
      }}>
        <Display live={live} muted={muted} />
        <Key />
        {[46, 630].map(left =>
          <div key={left} style={{ ...abs, left, top: 299, width: 84, height: 308, background: holes }} />)}
        <div style={{ ...abs, left: 361, bottom: 21 }}><Brand size={38} /></div>
      </div>
    </El>
  </div>;
}

// RMS peaks sampled from score.wav in 30 fps windows. Let bright transients decay
// over four to six frames. Each peak stops in the gap between adjacent segments.
function level(m: MotionBuilder) {
  const envelope = [
    [0, 6], [2, 11], [3, 9], [4, 17], [5, 14], [6, 15], [8, 11], [9, 16], [13, 9], [14, 14],
    [17, 8], [18, 11], [20, 9], [21, 17], [25, 8], [28, 15], [32, 8], [34, 17], [39, 8],
    [41, 18], [46, 7], [48, 15], [50, 10], [52, 17], [57, 8], [59, 14], [64, 7], [65, 17],
    [70, 6], [72, 18], [77, 6], [79, 15], [84, 4], [86, 17], [89, 10], [90, 17], [95, 6],
    [97, 19], [103, 8], [114, 7], [116, 10], [117, 7], [119, 19], [120, 19], [123, 0],
  ];
  const clip = (v: number) => 100 - 100 * Math.max(0, Math.min(282, 15 * v - 1)) / 282;
  for (let i = 1; i < envelope.length; i++) {
    const [frame, from] = envelope[i - 1], [end, to] = envelope[i];
    m.tween("meter", { clipRight: [clip(from), clip(to)] }, { at: frame / 30, duration: (end - frame) / 30, ease: "out" });
  }
}

type Pose = [scale: number, x: number, y: number, roll: number, pitch: number, yaw: number];

function camera(m: MotionBuilder, macro: boolean) {
  const positions: Pose[] = macro ? [
    [2.28, 12, 631, -6, 9, -6],
    [2.11, 0, 459, -2, 5, -2],
    [1.50, 0, 68, 0, 0, 0],
    [1.50, 0, 68, 0, 0, 0],
    [1.04, 0, -6, 0, 0, 0],
    [.95, -407, -6, 0, 0, 0],
    [.93, -407, -6, 0, 0, 0],
  ] : [
    [.88, -60, 2, -13, 24, -23],
    [1.03, -19, 0, -8, 20, -14],
    [1.16, 4, -10, 4, 24, 13],
    [1.18, 6, -10, 4, 23, 14],
    [1.02, 25, 0, 8, 11, 16],
    [.92, 415, -3, 7, 14, 9],
    [.9, 415, -3, 6, 12, 8],
  ];
  const times = [0, 1.65, 3.38, 4.72, m.time("payoff"), 9.16, 12];
  for (let i = 1; i < positions.length; i++) {
    const start = positions[i - 1], end = positions[i];
    m.tween("unit", {
      scale: [start[0], end[0]], x: [start[1], end[1]], y: [start[2], end[2]],
      rotate: [start[3], end[3]], rotateX: [start[4], end[4]], rotateY: [start[5], end[5]],
    }, { at: times[i - 1], duration: times[i] - times[i - 1], ease: i === 1 ? "out" : "inOut" });
  }
}

export default scene({
  view: ({ text, direction }) => (
    <Stage grain={.035} style={{ background: desk }}>
      <Device live={text.live} muted={text.muted} />
      <div style={{ ...abs, left: direction?.profile === "cinematic" ? 205 : 1093, top: 387 }}>
        <El ct="mark" style={{ ...abs, top: 28, left: 0, width: 135, height: 135, color: signal }}>
          <Brand size={135} />
        </El>
        <El ct="name" style={{
          ...abs, top: 0, left: 157, fontSize: 188, lineHeight: "186px", letterSpacing: "-.069em", fontWeight: 500,
        }}>{text.name}</El>
        <El ct="call" style={{
          ...abs, top: 217, left: 4, width: 640, color: "rgb(211 212 208)", fontSize: 63,
          lineHeight: "76px", letterSpacing: "-.04em",
        }}>{text.call}</El>
      </div>
    </Stage>
  ),
  motion(m, { direction }) {
    camera(m, direction?.profile !== "cinematic");
    level(m);
    // The travel bottoms out on the dry click. The retaining catch releases as mute latches.
    m.tween("pad", { scale: [1, .95], y: [-6, 8] }, { at: "action-0.1", duration: .1, ease: "out" });
    m.tween("pad", { scale: [.95, 1], y: [8, -6] }, { at: "result", duration: .26, ease: "responsive" });
    const close = { at: "result-0.033", duration: .033, ease: "out" } as const;
    m.tween("ring", { opacity: [0, 1] }, { at: "action", duration: .2, ease: "inOut" });
    m.tween("led", { opacity: [0, 1] }, close);
    m.tween("strike", { clipRight: [100, 0] }, close);
    const change = { at: "result", duration: 0 } as const;
    m.tween("live", { opacity: [1, 0] }, change);
    m.tween("muted", { opacity: [0, 1] }, change);
    m.tween("mark", { clipBottom: [100, 0] }, { at: "lockup-0.33", duration: .52, ease: "out" });
    m.tween("name", { opacity: [0, 1], x: [-24, 0] }, { at: "lockup-0.22", duration: .56, ease: "out" });
    m.tween("call", { opacity: [0, 1], y: [24, 0] }, { at: "lockup+0.15", duration: .6, ease: "out" });
  },
});
