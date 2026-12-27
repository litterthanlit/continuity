import { El, Stage, ctId, scene } from "continuity";
import { City, Glint, Stars, deep } from "../lib/sky.js";
import { paper, fire } from "../lib/instruments.js";

export default scene({
  view: ({ text }) => (
    <Stage grain={0.035} style={{ background: deep, color: paper }}>
      <Stars ct="stars" />
      <div style={{ position: "absolute", inset: 0, transform: "translateY(415px)", opacity: 0.64 }}>
        <City />
      </div>
      <svg viewBox="0 0 1920 1080" width="100%" height="100%" style={{ position: "absolute", inset: 0 }} data-layout-ignore>
        <defs>
          <linearGradient id="pass-track" x1="0" x2="1" y1="0" y2="0">
            <stop stop-color={fire} stop-opacity="0" />
            <stop offset=".62" stop-color={fire} stop-opacity=".85" />
            <stop offset="1" stop-color={paper} stop-opacity=".6" />
          </linearGradient>
        </defs>
        <path
          data-ct={ctId("trail")}
          pathLength="1"
          stroke-dasharray="1"
          fill="none"
          stroke="url(#pass-track)"
          stroke-width="2.9"
          d="M154 358Q952 -94.5 1454 465"
        />
      </svg>
      <div style={{ position: "absolute", left: 157, top: 333, letterSpacing: "-.076em", lineHeight: 1.04, fontWeight: 500 }}>
        <El ct="that" style={{ fontSize: 201 }}>
          {text.that}
        </El>
        <El ct="star" style={{ fontSize: 229, marginTop: 16 }}>
          {text.star}
        </El>
      </div>
      <Glint x={154} y={358} />
    </Stage>
  ),
  motion(m) {
    m.tween("stars", { x: [0, -35], y: [0, 28] }, { at: 0, duration: 4, ease: "inOut" });
    m.enter("that", "maskUp", { at: "that", split: "words", stagger: 0.11, duration: 0.65, ease: "out" });
    m.enter("star", "maskUp", { split: "lines", at: "star", duration: 0.55, ease: "out" });
    // The glint is in free flight. Its speed carries through the apex.
    m.formation([{ target: "glint", x: 1300, y: 107, bend: [74, -253] }], {
      at: 0,
      duration: 4,
      ease: "linear",
      allow: ["ease-linear"],
    });
    // The light follows the quadratic's parameter. SVG dashes advance by distance.
    // This curve fits the accumulated length of that same arc over the four seconds.
    m.tween("trail", { draw: [0, 1] }, {
      at: 0,
      duration: 4,
      ease: { type: "bezier", p: [0.36166, 0.46325, 0.66250, 0.64537] },
    });
    m.tween("trail", { opacity: [1, 0] }, { at: 3.2, duration: 0.64, ease: "inOut" });
    m.tween("rays", { rotate: [-27, 50] }, { at: 0, duration: 3.85, ease: "linear" });
    m.tween("glint", { scale: [0.44, 0.95] }, { at: 0, duration: 3.45, ease: "inOut" });
    m.tween("glint", { scale: [0.95, 2.6] }, { at: 3.68, duration: 0.32, ease: "inOut" });
    m.tween(["that", "star"], { y: [0, -48], opacity: [1, 0] }, { at: 3.53, duration: 0.35, stagger: 0.07, ease: "inOut" });
    m.tween("city", { y: [0, 166] }, { at: 3.4, duration: 0.6, ease: "inOut" });
  },
});
