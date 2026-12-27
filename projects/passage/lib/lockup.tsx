import { El, ctId } from "continuity";
import { paper, fire, ink } from "./instruments.js";
import { night } from "./sky.js";

// The same light crosses in front of the planet at the end of each lockup.
export function Lockup({ name, line, end = false }: { name: string; line: string; end?: boolean }) {
  const tint = end ? night : paper;
  const surface = end ? fire : night;
  return (
    <>
      <El ct="mark" data-layout-ignore style={{ position: "absolute", left: 307.5, top: 323.5, width: 433, height: 433 }}>
        <svg viewBox="-213 -213 426 426" width="100%" height="100%">
          <g transform="rotate(-32)">
            <ellipse data-ct={ctId("back")} rx="177" ry="66" fill="none" stroke={tint} stroke-width="16" />
            <circle r="114" fill={end ? tint : fire} />
            {!end && <circle data-ct={ctId("eclipse")} r="114" fill={ink} />}
            <g data-ct={ctId("front")}>
              <path stroke={surface} stroke-width="33" fill="none" d="M-131 44A177 66 0 0 0 131 44" />
              <path stroke={tint} stroke-width="16" fill="none" d="M-153 33A177 66 0 0 0 153 33" />
            </g>
            <g data-ct={ctId("satellite")}>
              <g data-ct={ctId("bead")} style={{ transformBox: "fill-box", transformOrigin: "center" }}>
                <circle r="27" stroke={surface} stroke-width="10" fill={paper} />
                {!end && <circle data-ct={ctId("hot")} r="27" fill={fire} />}
              </g>
            </g>
          </g>
        </svg>
      </El>
      <div style={{ position: "absolute", left: 727, top: 352, color: tint, whiteSpace: "nowrap", lineHeight: 1.12 }}>
        <El ct="name" style={{ fontSize: 222, letterSpacing: "-.079em", fontWeight: 500, paddingRight: 22 }}>
          {name}
        </El>
        <El
          ct={end ? "call" : "job"}
          style={{ marginLeft: 13, marginTop: 32, fontSize: 74, fontWeight: 400, letterSpacing: "-.048em" }}
        >
          {line}
        </El>
      </div>
    </>
  );
}
