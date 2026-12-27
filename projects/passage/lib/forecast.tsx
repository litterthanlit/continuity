import { El, ctId } from "continuity";
import { City, Stars, Glint, sunset } from "./sky.js";
import { paper, fire } from "./instruments.js";

const glass = "#24262a",
  stroke = "#636567";
const paths = ["M-90 147Q45 125 142 44T530 -41", "M-50 580Q216 380 520 478", "M60 740Q124 555 526 535"];

export function BearingWindow() {
  return (
    <El
      ct="navigator"
      data-ct-ui
      style={{
        position: "absolute",
        left: -566,
        top: 218,
        width: 503,
        height: 644,
        overflow: "hidden",
        borderRadius: 32,
        background: glass,
        border: "2px solid " + stroke,
      }}
    >
      <svg viewBox="0 0 503 644" width="100%" height="100%" fill="none" data-layout-ignore>
        <g stroke={stroke} stroke-width="1.5" opacity=".66">
          {paths.map((d, i) => (
            <g key={i}>
              {Array.from({ length: 6 }, (_, j) => (
                <path key={j} d={d} transform={"translate(" + j * 18 + " " + j * 19 + ")"} />
              ))}
            </g>
          ))}
        </g>
        <g transform="translate(239 322)">
          <circle r="193" fill={glass} stroke={stroke} stroke-width="2" />
          <circle r="178" stroke={paper} stroke-width="13" stroke-dasharray="2 13.95" opacity=".72" />
          <circle r="130" stroke={stroke} stroke-width="1.5" />
          <path stroke={stroke} stroke-width="2" d="M-169 0H169M0 -169V169" />
          <g data-ct={ctId("needle")}>
            <path fill={fire} d="M0 -143L-31 0H31Z" />
            <path fill={paper} d="M0 143L-31 0H31Z" />
            <circle r="13" fill={glass} />
          </g>
        </g>
      </svg>
    </El>
  );
}

// A live crop of the very next scene. The crop opens and its contents land
// on the same pixels as the first frame of the exterior.
export function Forecast() {
  return (
    <El
      ct="forecast"
      data-ct-ui
      style={{ position: "absolute", left: 1320, top: 0, width: 1920, height: 1080, background: sunset }}
    >
      <Stars ct="preview-stars" />
      <City />
      <Glint x={161} y={384} />
    </El>
  );
}
