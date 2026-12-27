import { ctId, El } from "continuity";

// A diagram of the station seen slightly from below. Keep the amber cells,
// cold radiators and the white pressurised modules on distinct material scales.
const rail = "#ddd9cd",
  edge = "#53606d",
  gold = "#ffc673";
function Materials() {
  return (
    <defs>
      <linearGradient id="titanium">
        <stop stop-color="#525c6d" />
        <stop offset=".14" stop-color="#c5c6c2" />
        <stop offset=".32" stop-color="#fffff3" />
        <stop offset=".58" stop-color="#c1c6c9" />
        <stop offset=".78" stop-color="#778190" />
        <stop offset=".94" stop-color="#414d60" />
        <stop offset="1" stop-color="#d5b690" />
      </linearGradient>
      <linearGradient id="copper" x1="0" x2="1" y1="0" y2=".6">
        <stop stop-color="#ffce81" />
        <stop offset=".28" stop-color="#fb8339" />
        <stop offset=".78" stop-color="#d04b1c" />
        <stop offset="1" stop-color="#7b3326" />
      </linearGradient>
      <pattern id="cells" width="10" height="14" patternUnits="userSpaceOnUse">
        <path d="M.6 0V14M0 1H10" stroke="#291b24" stroke-width="1.8" />
        <path d="M0 2.5H10" stroke="#efbc7e" opacity=".8" stroke-width=".8" />
      </pattern>
      <pattern id="lattice" patternUnits="userSpaceOnUse" width="28" height="26" x="0" y="-13">
        <path d="M0 0L28 26M28 0L0 26M.7 0V26" stroke={rail} fill="none" stroke-width="2.3" />
      </pattern>
      <pattern id="ribs" patternUnits="userSpaceOnUse" width="9" height="23">
        <rect width="9" height="23" fill="#d5d9d4" />
        <path d="M0 0H9V23H0Z" fill="none" stroke="#6b788f" stroke-width="1.5" />
        <path d="M0 5H9" stroke="#fdfcf1" stroke-width="1.5" />
      </pattern>
    </defs>
  );
}

function ArrayWing({ x, side, index }: { x: number; side: number; index: number }) {
  return (
    <g transform={"translate(" + x + " 0) scale(1 " + side + ")"}>
      <g data-ct={ctId("wing" + index)} style={{ transformOrigin: "0 0" }}>
        <path d="M-5 0V262H5V0" fill="url(#titanium)" />
        <path d="M-54 32H54M-54 262H54" stroke={rail} stroke-width="4" />
        {[-52, 8].map((x) => (
          <g key={x}>
            <rect x={x} y="35" width="44" height="224" fill="url(#copper)" stroke={gold} stroke-width="1.5" />
            <rect x={x} y="35" width="44" height="224" fill="url(#cells)" />
            <path d={"M" + x + " 84h44M" + x + " 140h44M" + x + " 196h44"} stroke="#351c19" stroke-width="3" />
            <path d={"M" + x + " 36v224"} stroke="#ffe0a2" stroke-width="2.5" />
          </g>
        ))}
        <rect x="-10" width="20" height="29" rx="4" fill="url(#titanium)" />
        <path d="M-11 21H11M-9 13H9" stroke="#3b4554" stroke-width="3" />
      </g>
    </g>
  );
}

function Module({ x, y, w, h, angle = 0 }: { x: number; y: number; w: number; h: number; angle?: number }) {
  const d = w / 2;
  return (
    <g transform={"translate(" + x + " " + y + ") rotate(" + angle + ")"}>
      <rect x={-d} y={-h / 2} width={w} height={h} rx={w * 0.2} fill="url(#titanium)" stroke="#536170" stroke-width="1.2" />
      {[-1, 1].map((side) => (
        <g key={side} transform={"scale(1 " + side + ")"}>
          <rect x={-d - 1} width={w + 2} y={h / 2 - 13} height="5" rx="1" fill="#525865" opacity=".9" />
          <rect x={-d} width={w} y={h / 2 - 8} height="2" fill={rail} />
          <rect x={-d + 5} width={w - 10} y={h / 2 - 2} height="5" fill="#74665b" />
        </g>
      ))}
      <rect x={-w * 0.24} y={-h * 0.21} width={w * 0.18} height={h * 0.24} fill={edge} opacity=".7" />
      <path
        d={"M" + -d + " 0h" + w + "M" + (d - 7) + " " + -h * 0.2 + "v" + h * 0.4}
        stroke="#2b3848"
        stroke-width="1.5"
        opacity=".47"
      />
      <circle cx={w * 0.12} cy={-h * 0.14} r={w * 0.07} fill="#172334" stroke={gold} stroke-width="1" />
    </g>
  );
}

export function Station() {
  return (
    <El ct="craft" data-layout-ignore style={{ position: "absolute", left: 732, top: 11, width: 1190, height: 1010 }}>
      <svg viewBox="-650 -552 1300 1104" width="100%" height="100%">
        <Materials />
        <g transform="rotate(-23) skewX(9)">
          {[-1, 1].map((dir) => (
            <g key={dir} transform={"scale(" + dir + " 1)"}>
              <path d="M63 -53H253M100 -39H240M280 -16V68H390" stroke="#8c9aaa" fill="none" stroke-width="5" />
              {[75, 147, 219].map((x, i) => (
                <g key={i} transform={"translate(" + x + " -40) skewX(-19)"}>
                  <rect x="-24" y="-100" width="49" height="198" fill="url(#ribs)" stroke={rail} stroke-width="2" />
                  <rect x="-1" y="-100" width="4" height="198" fill={edge} />
                </g>
              ))}
            </g>
          ))}
          <rect x="-470" y="-15" width="940" height="32" fill="#253041" />
          <rect x="-475" y="-13" width="950" height="26" fill="url(#lattice)" />
          <path d="M-475 -15H475M-475 13H475" stroke="#f2e7ca" stroke-width="5" />
          <path d="M-472 20H472" stroke={edge} stroke-width="6" />
          {[-434, -305, 305, 434].map((x, i) => (
            <g key={x}>
              <ArrayWing x={x} side={1} index={i * 2} />
              <ArrayWing x={x + 8} side={-1} index={i * 2 + 1} />
              <rect x={x - 19} y="-18" width="43" height="35" rx="5" fill="#45505e" stroke={rail} stroke-width="2" />
              <circle cx={x + 3} r="10" fill={gold} stroke="#1b2731" stroke-width="4" />
            </g>
          ))}
          <g transform="rotate(-4)">
            <path d="M-101 -127H105M-96 149H100M-72 -174H74" stroke="#b3bac1" stroke-width="6" />
            {[-1, 1].map((dir) => (
              <g key={dir} transform={"scale(" + dir + " 1)"}>
                <rect x="37" y="-195" width="113" height="43" fill="#455471" stroke="#c1cad2" stroke-width="2" />
                <rect x="37" y="-195" width="113" height="43" fill="url(#cells)" opacity=".68" />
                <rect x="49" y="126" width="88" height="45" fill="url(#ribs)" stroke="#687388" stroke-width="2" />
              </g>
            ))}
            <Module x={0} y={-149} w={42} h={97} />
            <Module x={0} y={-73} w={61} h={76} />
            <Module x={0} y={8} w={74} h={94} />
            <Module x={0} y={103} w={64} h={109} />
            <Module x={0} y={185} w={40} h={51} />
            <Module x={-94} y={56} w={54} h={136} angle={90} />
            <Module x={72} y={58} w={48} h={86} angle={90} />
            <path d="M26 162L14 188V218L-1 238L-16 218V189L-25 162Z" fill="url(#titanium)" stroke={edge} stroke-width="2" />
            <path d="M-116 -26L-144 -76L-219 -58L-258 -73" stroke={rail} stroke-width="8" fill="none" stroke-linejoin="round" />
            <circle cx="-144" cy="-76" r="8" fill={edge} stroke={rail} stroke-width="3" />
            <circle r="26" cy="48" stroke="#eee9dc" stroke-width="5" fill="#6c7076" />
            <circle r="16" cy="48" stroke={gold} stroke-width="2.5" fill="#192739" />
            <path d="M-118 109L-80 68M-80 68L-53 93" fill="none" stroke={rail} stroke-width="5" />
            <ellipse cx="-115" cy="105" rx="24" ry="12" transform="rotate(22 -115 105)" fill={rail} />
            <circle cx="-115" cy="105" r="4" fill="#595b5e" />
          </g>
        </g>
      </svg>
    </El>
  );
}
