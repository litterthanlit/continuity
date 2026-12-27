import { Cursor, El, Stage, scene } from "continuity";

const abs = { position: "absolute" } as const;
const fill = { ...abs, inset: 0 };
const paper = "#fffdf6", ink = "#141918";
const shadow = "0 1px 3px #20180b26,0 6px 12px #29160213,0 25px 55px #4e391722";

// Actual pixels in the 1536 × 1024 pool print, in horizontal reading order.
// Photograph, registration rings and loose pieces share the same coordinates.
const samples = [
  [281, 352, "#f8c048"],
  [440, 126, "#1f59a4"],
  [780, 328, "#e1562f"],
  [931, 891, "#0d7a7c"],
  [1181, 370, "#081022"],
] as const;

const frame = (wide: boolean) => wide ? { y: 540, width: 1944 } : { y: 446, width: 1080 };
const press = (wide: boolean) => wide ? 840 : 930;
const stack = (wide: boolean) => wide ? { x: 960, y: 362 } : { x: 622, y: 556 };

export default scene({
  view: ({ text, direction }) => {
    const wide = direction?.profile === "cinematic";
    const { width, y } = frame(wide);
    const height = width * 2 / 3;
    const aim = press(wide);
    const logo = stack(wide);
    return (
      <Stage grain={0.038} style={{ color: ink }}>
        <El ct="print" style={{ ...abs, left: 960 - width / 2, top: y - height / 2, width, height }}>
          <El ct="trim" style={{ ...abs, inset: -180 }}>
            <div style={{ ...abs, inset: wide ? 120 : 156, background: paper, boxShadow: shadow }} />
            <El ct="photo" style={{ ...abs, inset: 180, background: "url(assets/pool.png) center/cover no-repeat" }} />
          </El>
        </El>

        <El ct="tool" data-ct-ui style={{
          ...abs, left: 696, top: aim - 62, height: 124, width: 528, borderRadius: 80,
          color: wide ? ink : paper, background: wide ? paper : ink,
          display: "flex", alignItems: "center", justifyContent: "center", gap: 20,
          boxShadow: wide ? shadow : undefined,
        }}>
          <svg width={58} height={58} viewBox="0 0 58 58" fill="none" stroke="currentColor" stroke-width="4" data-layout-ignore>
            <path d="M22 13l23 23M37 27l-18 18-10 4 4-10 18-18M27 18L38 7C46-1 59 12 51 20L40 31" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
          <El ct="action" style={{ fontSize: 54, fontWeight: 500, letterSpacing: "-.045em", lineHeight: 1.2 }}>{text.action}</El>
        </El>
        <div style={{ ...abs, left: 1430, top: aim + 66, transformOrigin: "0 0", transform: "scale(1.55)" }}>
          <Cursor ct="cursor" />
        </div>

        <El ct="swatches" style={fill}>
          {samples.map(([x, v, color], i) => (
            <El key={i} ct={"chip" + i} style={{
              ...abs, width: 144, height: 576,
              left: 960 + (x - 768) * width / 1536 - 72,
              top: y + (v - 512) * width / 1536 - 288,
            }}>
              <El ct={"ink" + i} style={{ ...fill, background: color }} />
              <El ct={"rim" + i} style={{
                ...abs, width: 144, height: 144, top: 216,
                borderRadius: "50%", border: "9px solid " + paper, boxShadow: "0 5px 16px #211d1745",
              }} />
              {wide && <El ct={"pin" + i} style={{
                ...abs, left: 52, bottom: 52, width: 40, height: 40, borderRadius: "50%",
                background: paper, boxShadow: "inset 0 3px 4px #00000052",
              }} />}
            </El>
          ))}
        </El>

        <El ct="mark" style={{ ...abs, top: logo.y - 44, left: logo.x - 44, width: 88, height: 88 }} data-layout-ignore>
          <svg width={88} height={88} viewBox="0 0 88 88" fill={paper}>
            <circle cx="44" cy="44" r="13" />
          </svg>
        </El>
        <El ct="name" style={{
          ...abs, left: wide ? 380 : 850, width: wide ? 1160 : 780, top: wide ? 429 : 270,
          textAlign: "center", fontSize: wide ? 282 : 316, lineHeight: 1.2, fontWeight: 500, letterSpacing: "-.086em",
          paddingRight: 22,
        }}>{text.name}</El>
        <El ct="call" style={{
          ...abs, left: 360, width: 1200, top: wide ? 784 : 684, textAlign: "center",
          fontSize: 70, lineHeight: 1.2, fontWeight: 400, letterSpacing: "-.046em",
        }}>{text.call}</El>
      </Stage>
    );
  },
  motion(m, { direction }) {
    const wide = direction?.profile === "cinematic";
    const { width, y } = frame(wide);
    const logo = stack(wide);
    const target = wide ? 1398 : 534;
    const zoom = 810 / width;

    // Set a proof on the table or begin inside its image and gradually reveal the crop.
    m.tween("print", {
      scale: [wide ? 1.37 : 1.18, 1],
      x: [wide ? -200 : 0, 0],
      y: [wide ? 62 : 110, 0],
      rotate: [wide ? 0 : -4, 0],
    }, { at: 0, duration: wide ? 3.8 : 1.8, ease: "out" });
    m.tween("tool", { opacity: [0, 1] }, { at: 1.32, duration: 0 });
    m.tween("tool", { y: [24, 0], scale: [0.96, 1] }, { at: 1.32, duration: 0.4, ease: "out" });
    m.tween("cursor", { opacity: [0, 1] }, { at: 2.45, duration: 0.2, ease: "out" });
    m.formation([{ target: "cursor", x: -163, y: -23, bend: [0, -26] }], { at: 2.45, duration: 1.21, ease: "inOut" });
    m.click("cursor", { at: "action" });
    m.tween("tool", { scale: [1, 0.935] }, { at: "action-0.1", duration: 0.1, ease: "out" });
    m.tween("tool", { scale: [0.935, 1] }, { at: "action", duration: 0.3, ease: "responsive" });
    m.tween("cursor", { opacity: [1, 0], y: [-23, -10] }, { at: "action+0.14", duration: 0.19, ease: "out" });
    m.tween("tool", { clipTop: [0, 100] }, { at: "action+0.15", duration: 0.22, ease: "inOut" });
    m.tween("tool", { opacity: [1, 0] }, { at: "action+0.37", duration: 0 });

    // The print moves only after the five dots break contact.
    m.tween("print", { x: [0, target - 960], y: [0, 540 - y], scale: [1, zoom], rotate: [0, wide ? 5 : 0] },
      { at: "result+0.12", duration: 1.46, ease: "inOut" });
    m.tween("trim", { clipRight: wide ? [0, 0] : [0, 100], clipLeft: wide ? [0, 100] : [0, 0] },
      { at: "lockup-0.28", duration: 0.72, ease: "inOut" });

    samples.forEach(([px, py], i) => {
      const id = "chip" + i;
      const x0 = 960 + (px - 768) * width / 1536;
      const y0 = y + (py - 512) * width / 1536;
      const at = 4.05 + i * 0.055;
      const lift = m.time("result") + 0.097 * (wide ? i : 4 - i);
      const angle = wide ? (i - 2) * 25 : 0;
      const rad = angle * Math.PI / 180;
      const x1 = wide ? 505 + Math.sin(rad) * 216 : 1116 + i * 146;
      const y1 = wide ? 778 - Math.cos(rad) * 216 : 540;
      m.tween(id, { scale: [0.25, 0.55], opacity: [0, 1] }, { at, duration: 0.18, ease: "out" });
      m.tween("rim" + i, { opacity: [1, 0] }, { at: lift + 0.60, duration: 0.22, ease: "out" });
      m.formation([{ target: id, x: x1 - x0, y: y1 - y0, scale: 1, bend: [0, -95 - i * 20] }],
        { at: lift, duration: 1.78, ease: "inOut" });
      m.tween(id, { rotate: [0, angle] }, { at: lift + 0.41, duration: 1.37, ease: "inOut" });
      // One capsule clipped to a disc at pickup, then extended into a colour leaf.
      m.tween("ink" + i, { clipTop: [37.5, 0], clipBottom: [37.5, 0], clipRound: [72, 72] },
        { at: lift + 0.84, duration: 1.42, ease: "inOut" });
      if (wide) {
        m.tween("pin" + i, { opacity: [0, 1] }, { at: lift + 2.0, duration: 0.28, ease: "out" });
        m.tween("pin" + i, { opacity: [1, 0] }, { at: 8.8, duration: 0.1, ease: "out" });
      }
      const endAngle = (i - 2) * 37;
      const theta = endAngle * Math.PI / 180;
      const size = wide ? 0.44 : 0.49;
      const end = m.time("lockup") - 0.17 + i * 0.055;
      m.formation([{ target: id, x: logo.x - x0 + Math.sin(theta) * 216 * size,
        y: logo.y - y0 - Math.cos(theta) * 216 * size, scale: size, bend: [0, -66] }],
        { at: end, duration: 0.92, ease: "inOut" });
      m.tween(id, { rotate: [angle, endAngle] }, { at: end, duration: 0.92, ease: "inOut" });
    });
    m.tween("mark", { opacity: [0, 1], scale: [0.3, 1] }, { at: 9.91, duration: 0.19, ease: "out" });
    // Hide the copy until its reveal starts so the audit sees no stray text behind the photograph.
    m.tween("name", { opacity: [0, 1] }, { at: 9.61, duration: 0 });
    m.tween("name", { y: [46, 0], clipBottom: [100, 0] }, { at: 9.61, ease: "out", duration: 0.55 });
    m.tween("call", { opacity: [0, 1] }, { at: 9.97, duration: 0 });
    m.tween("call", { y: [24, 0], clipBottom: [100, 0] }, { at: 9.97, ease: "out", duration: 0.52 });
  },
});
