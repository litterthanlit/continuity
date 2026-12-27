import { El, ctId } from "continuity";
import { center, paper } from "./instruments.js";

// One repeatable night sky for the opening, the station and the view over town.
// Batch lights of like brightness into paths to keep the 4K scene inexpensive.
function noise(n: number) {
  const x = Math.sin(n * 195.151 + 172.7) * 42753.761;
  return x - Math.floor(x);
}
function scatter(count: number, sample: (i: number) => string) {
  return Array.from({ length: count }, (_, i) => sample(i)).join("");
}
const field = [1450, 340, 90, 14].map((stars, level) =>
  scatter(stars, (i) => {
    const n = i + level * 2113;
    const x = Math.round(2000 * noise(n) - 40);
    const y = Math.round(1300 * noise(n + 211) - 120);
    const size = [1.2, 1.8, 2.6, 4][level];
    return "M" + x + " " + y + "h" + size;
  }),
);

export const night = "#080d19";
export const deep =
  // litt-allow: litt-gradient (dawn light on the illustrated horizon)
  "radial-gradient(ellipse 75% 65% at 73% 109%, #f8b578 0%, #a1746d 14%, #4b536a 30%, #1c304c 49%, #101b32 66%, transparent 100%),linear-gradient(155deg,#070911,#101e34)";
const starlight = ["#f5d6b1", "#f1f3ff"];
export function Stars({ ct }: { ct: string }) {
  return (
    <El ct={ct} style={{ position: "absolute", inset: -125, pointerEvents: "none" }}>
      <svg viewBox="0 0 1920 1080" width="100%" height="100%" data-layout-ignore>
        {field.map((d, i) => (
          <path
            key={i}
            d={d}
            fill="none"
            stroke={starlight[i === 2 ? 0 : 1]}
            opacity={[0.38, 0.56, 0.74, 0.94][i]}
            stroke-linecap="round"
            stroke-width={[1.05, 1.55, 2.3, 3.2][i]}
          />
        ))}
      </svg>
    </El>
  );
}

// A hierarchy of a pinpoint, a narrow flare and a much softer atmosphere.
// litt-allow: litt-gradient (falloff from a visible point source)
const flare = "radial-gradient(closest-side,#fff9dcc7,#ffcb7e69 14%,#fd9c502d 32%,transparent 100%)";
export function Glint({ x, y }: { x: number; y: number }) {
  return (
    <El ct="glint" data-layout-ignore style={{ ...center, inset: "auto", left: x - 115, top: y - 115, width: 230, height: 230 }}>
      <div style={{ ...center, background: flare }} />
      <svg viewBox="-100 -100 200 200" width="100%" height="100%">
        <g data-ct={ctId("rays")}>
          <path d="M0 -51 C2 -7 4 -4 88 0C4 4 2 7 0 51C-2 7 -4 4 -88 0C-4 -4 -2 -7 0 -51" fill={paper} />
          <path d="M0 -27L3 -3L27 0L3 3L0 27L-3 3L-27 0L-3 -3Z" transform="rotate(45)" fill="#ffefdb" opacity=".8" />
        </g>
        <circle r="10" fill="#ffcf89" />
        <circle r="8.6" fill="white" />
      </svg>
    </El>
  );
}

const windows = ["#ffa75a", "#ffe4a3", "#84a5c4", "#e7c589"];
// Silhouettes with shorter buildings on either side of the river.
const blocks = [
  [0, 76, 90],
  [80, 96, 66],
  [180, 60, 106],
  [247, 96, 79],
  [352, 62, 170],
  [421, 57, 139],
  [485, 96, 103],
  [585, 51, 86],
  [650, 41, 108],
  [697, 76, 127],
  [777, 85, 200],
  [865, 39, 113],
  [909, 67, 156],
  [981, 51, 106],
  [1048, 81, 251],
  [1136, 55, 146],
  [1198, 43, 199],
  [1245, 78, 155],
  [1331, 68, 124],
  [1408, 84, 108],
  [1498, 72, 187],
  [1577, 55, 107],
  [1640, 101, 128],
  [1752, 53, 184],
  [1813, 88, 108],
  [1907, 52, 124],
];
function Building({ x, w, h }: { x: number; w: number; h: number }) {
  const cols = Math.floor((w - 4) / 9);
  return (
    <g transform={"translate(" + x + " " + (955 - h) + ")"}>
      <rect width={w} height={h + 15} fill="#192336" />
      <path d={"M" + w + " 0l11 9v" + (h + 11) + "h-11Z"} fill="#101a2b" />
      <rect x={w * 0.14} width={w * 0.62} y="-6" height="7" fill="#192336" />
      {h > 170 && (
        <g stroke="#172033" stroke-width="2">
          <path d={"M15 0v-35m7 35v-22M" + (w - 12) + " 0v-25"} />
          <circle cx={15} cy={-35} r={1.9} fill="#ff6540" stroke="none" />
        </g>
      )}
      {windows.map((tint, k) => (
        <path
          key={k}
          stroke={tint}
          opacity={0.88 - k * 0.12}
          stroke-width="3"
          d={scatter(cols * Math.floor((h - 7) / 9), (j) =>
            Math.floor(noise(j + x * 47) * 14) === k
              ? "M" + (4 + (j % cols) * 9) + " " + (8 + Math.floor(j / cols) * 9) + "h5"
              : "",
          )}
        />
      ))}
    </g>
  );
}

function Bridge() {
  const steel = "#0c1421";
  return (
    <g stroke={steel} stroke-linejoin="round" fill="none">
      <path stroke-width="13" d="M-50 910H1020" />
      <path stroke-width="4" d="M-50 890H1020M-50 896H1020" />
      <path stroke-width="5" d="M-35 866Q112 830 193 717Q450 1030 707 717Q806 841 1022 878" />
      <path
        stroke-width="2"
        d={scatter(27, (i) => {
          const t = (i + 1) / 28;
          return "M" + (193 + 514 * t) + " 889V" + (717 + 626 * t * (1 - t)).toFixed(1);
        })}
      />
      {[193, 707].map((x) => (
        <g key={x} transform={"translate(" + x + " 0)"}>
          <path stroke-width="14" d="M-13 1000V714L0 694L13 714V1000" />
          <path stroke-width="4" d="M-15 757L13 730M-14 807L14 772M-13 830L14 870M-13 838L14 805M-24 717H24M-24 726H24" />
          <path d="M-30 952H30V1005H-30Z" fill={steel} />
          <circle cy={689} fill="#ff7c42" stroke="none" r="3" />
        </g>
      ))}
      <path stroke="#ffb360" stroke-width="5" d="M0 897H1024" stroke-dasharray="4 28 5 27" />
      <path stroke={paper} stroke-width="2" d="M0 897H1024" stroke-dasharray="3 29" />
    </g>
  );
}

const hills = [
  "M-50 660L63 602L140 608L245 634L315 643L371 609L469 574L572 631L640 647L742 690L974 616L1098 635L1312 622L1407 580L1469 556L1523 506L1551 511L1575 492L1638 545L1740 609L1868 616L1970 564V990H-50Z",
  "M-50 640Q75 701 178 678T451 711T860 690T1205 701T1510 685T1891 651L2000 612V1000H-50Z",
  "M-50 602Q74 635 213 716T540 753T921 798T1190 749T1511 773T1950 662V1000H-50Z",
];
export const sunset =
  // litt-allow: litt-gradient (the sunset behind the dark foreground planes)
  "radial-gradient(ellipse 84% 58% at 70% 73%, #ffc580, #c67961 19%, #6f5163 32%, #283754 53%, #101e36 81%, #080e1a)";
export function City() {
  return (
    <El ct="city" style={{ position: "absolute", inset: 0 }}>
      <svg viewBox="0 0 1920 1080" width="100%" height="100%" data-layout-ignore>
        <defs>
          <linearGradient id={ctId("water")} x1="0" x2="0" y1="0" y2="1">
            <stop stop-color="#292f43" />
            <stop offset="1" stop-color="#0d1525" />
          </linearGradient>
        </defs>
        <g data-ct={ctId("hills")}>
          <path d={hills[0]} fill="#735b6b" />
          <path fill="#f1b689" d="M1475 550L1523 506L1551 511L1575 492L1610 522L1576 506L1567 526L1542 521L1547 535L1516 521Z" />
          <path d={hills[1]} fill="#423e57" />
          <path d={hills[2]} fill="#2b3045" />
          {windows.map((tint, k) => (
            <path
              key={k}
              stroke={tint}
              opacity=".82"
              stroke-width="1.8"
              d={scatter(280, (i) => {
                const x = Math.round(noise(6120 * k + i) * 1920);
                const y = Math.round(795 + noise(i * 3 + 41 * k) * 110 - Math.abs(1100 - x) * 0.075);
                return "M" + x + " " + y + "h3";
              })}
            />
          ))}
        </g>
        <g data-ct={ctId("blocks")}>
          {blocks.map(([x, w, h]) => (
            <Building key={x} x={x} w={w} h={h} />
          ))}
          <rect x="-45" y="928" width="2030" height="50" fill="#101928" />
          <path stroke="#ffd28d" stroke-width="5" stroke-dasharray="3 12 3 11 2 7 9 10 5 9 3 31" d="M0 940H1920" />
          <path stroke="#ff8d4a" stroke-width="2" stroke-dasharray="34 4 5 18 2 6" d="M0 946H1920" />
          <rect x="-45" y="958" width="2030" height="400" fill={"url(#" + ctId("water") + ")"} />
          {windows.map((tint, k) => (
            <path
              key={k}
              stroke={tint}
              opacity=".64"
              stroke-width="1.8"
              d={scatter(190, (i) => {
                const x = 131 * ((i * 3 + k) % 15) + Math.round(noise(214 * i + k) * 26);
                return (
                  "M" + x + " " + (963 + Math.round(135 * Math.pow(noise(97 * i + k), 2))) + "h" + (4 + Math.round(noise(i) * 12))
                );
              })}
            />
          ))}
        </g>
        <g data-ct={ctId("bridge")}>
          <Bridge />
        </g>
      </svg>
    </El>
  );
}
