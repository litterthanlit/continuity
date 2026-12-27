import { El, ctId } from "continuity";

export const ink = "#181919",
  paper = "#f4f2eb",
  fire = "#ff632d";
const muted = "#cbcbc4";
export const center = { position: "absolute", inset: 0, display: "grid", placeItems: "center" } as const;

export const instruments = [
  ["compass", "direction", "bearing"],
  ["clock", "span", "length"],
  ["angle", "altitude", "peak"],
] as const;

function Ticks({ n, radius, length, weight, tint }: { n: number; radius: number; length: number; weight: number; tint: string }) {
  return (
    <g stroke={tint} stroke-width={weight}>
      {Array.from({ length: n }, (_, i) => (
        <path key={i} transform={"rotate(" + (i * 360) / n + ")"} d={"M0 " + -radius + "v" + length * (i % 5 === 0 ? 2 : 1)} />
      ))}
    </g>
  );
}

export function Instrument({ kind }: { kind: string }) {
  return (
    <svg viewBox="-96 -96 192 192" width="100%" height="100%" fill="none" stroke={ink} stroke-width="3" data-layout-ignore>
      <circle r="94" fill={paper} stroke="#aaa9a1" stroke-width="2" />
      <Ticks n={60} radius={84} length={6} weight={2} tint="#868780" />
      {kind === "compass" && (
        <g transform="rotate(-45)">
          <path fill={ink} stroke="none" d="M-17 0L0 62 17 0Z" />
          <path fill={fire} stroke="none" d="M-17 0L0 -62 17 0Z" />
          <circle r="6" fill={paper} stroke="none" />
        </g>
      )}
      {kind === "clock" && (
        <g stroke-linecap="round">
          {/* Four minutes span four of the sixty divisions. The main dial gives the time of day. */}
          <path d="M0 -67A67 67 0 0 1 27.25 -61.21" stroke={fire} stroke-width="11" />
          <path d="M0 -84V-57" stroke-width="6" />
          <path transform="rotate(24)" d="M0 16V-43" stroke={fire} stroke-width="8" />
          <circle r="7" fill={ink} />
        </g>
      )}
      {kind === "angle" && (
        <g>
          <path d="M-46 28 A76 76 0 0 1 -4 -39L-46 28Z" fill="#e1dfd7" stroke="none" />
          <path d="M-53 28H55" stroke-width="5" />
          <path d="M-47 28L-6 -49" stroke={fire} stroke-width="5" />
          <path d="M-20 28A27 27 0 0 0 -34 4" />
          <circle cx="-6" cy="-49" r="7" stroke="none" fill={fire} />
        </g>
      )}
    </svg>
  );
}

export function Dial({ text }: { text: Record<string, string> }) {
  return (
    <El
      ct="dial"
      data-ct-ui
      style={{
        position: "absolute",
        left: -384,
        top: -384,
        width: 768,
        height: 768,
        borderRadius: "50%",
        background: ink,
        color: paper,
        boxShadow: "0 0 0 2px #121414, inset 0 0 0 6px #32332f, 0 0 42px #12141423",
      }}
    >
      <svg viewBox="-384 -384 768 768" width="100%" height="100%" fill="none" data-layout-ignore>
        <circle r="368" stroke="#777770" stroke-width="1.5" />
        <g data-ct={ctId("ticks")}>
          <Ticks n={180} radius={350} length={14} weight={2.2} tint="#c2c2b9" />
          <circle r="310" stroke="#73746f" stroke-width="1" />
          <path d="M-252 180A310 310 0 0 1 270 -152" stroke={fire} stroke-width="8" />
          <circle cx="270" cy="-152" r="13" fill={fire} stroke={ink} stroke-width="4" />
        </g>
        <g stroke={paper} stroke-width="2" opacity=".24">
          <path d="M-94 -225H94M-94 225H94" />
        </g>
        <circle cy="-225" r="6" fill={fire} />
        <path d="M-9 225L0 216L9 225L0 234Z" fill={paper} />
      </svg>
      <div
        style={{
          ...center,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 12,
          lineHeight: 1.12,
          letterSpacing: "-.035em",
          fontSize: 54,
        }}
      >
        <El ct="when" style={{ color: muted }}>
          {text.when}
        </El>
        <El
          ct="time"
          style={{ fontWeight: 500, fontSize: 136, letterSpacing: "-.075em", whiteSpace: "nowrap", paddingRight: 10 }}
        >
          {text.time}
        </El>
        <El ct="place" style={{ color: muted }}>
          {text.place}
        </El>
      </div>
    </El>
  );
}
