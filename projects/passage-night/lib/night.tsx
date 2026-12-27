import { El } from "continuity";

export const signal = "#ff632d";
export const ivory = "#f4f2eb";
export const abs = { position: "absolute" } as const;
export const fill = { ...abs, inset: 0 };
export const centered = { ...fill, display: "flex", justifyContent: "center", alignItems: "center" } as const;

// A fixed plate. Only the light moves after the viewfinder opens.
export function Skyline() {
  return <El ct="sky" style={{ ...fill, background: "url(assets/night.png) center/cover no-repeat" }} />;
}

export function Trace({ id }: { id: string }) {
  return (
    <El ct={id} style={fill} data-layout-ignore>
      <svg viewBox="0 0 1920 1080" width="100%" height="100%" fill="none">
        <path d="M640 345Q1170 310 1490 676" stroke="#fc965f" stroke-width="4" stroke-dasharray="11 13" stroke-linecap="round" />
        <circle cx="640" cy="345" r="13" fill={ivory} />
        <circle cx="1490" cy="676" r="50" stroke={signal} stroke-width="4" />
      </svg>
    </El>
  );
}

export function Beacon({ x = 1490, y = 676, white = false }: { x?: number; y?: number; white?: boolean }) {
  const size = white ? 13 : 29;
  return (
    <El
      ct="point"
      data-layout-ignore
      style={{
        ...abs,
        left: x - 80,
        top: y - 80,
        width: 160,
        height: 160,
        pointerEvents: "none",
      }}
    >
      <div style={{ ...centered }}>
        <div
          style={{
            width: size,
            height: size,
            borderRadius: "50%",
            background: white ? "white" : signal,
            boxShadow: white ? "0 0 8px 3px #fff,0 0 26px 8px #f7c799,0 0 65px 20px #ff9a554d" : "0 0 34px 5px #ff672b88",
          }}
        />
      </div>
      {white && (
        <El ct="halo" style={fill}>
          <svg viewBox="0 0 160 160" width="100%" height="100%">
            <path fill={ivory} opacity=".82" d="M14 80Q78 79 80 63Q82 79 146 80Q82 81 80 97Q78 81 14 80" />
          </svg>
        </El>
      )}
    </El>
  );
}

export function Bell({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="-45 -45 90 90"
      fill="none"
      stroke="currentColor"
      stroke-width="7"
      stroke-linecap="round"
      stroke-linejoin="round"
      data-layout-ignore
    >
      <path d="M-25 -8A25 25 0 0 1 25 -8Q25 12 35 18V22H-35V18Q-25 12 -25 -8ZM-9 33Q0 42 9 33M0 -40V-33" />
    </svg>
  );
}

export function Ticks({ pitch, height, count }: { pitch: number; height: number; count: number }) {
  return (
    <svg width={2 * count * pitch + 10} height={height} data-layout-ignore>
      {Array.from({ length: 2 * count + 1 }, (_, i) => {
        const n = Math.abs(i - count);
        return (
          <rect
            key={i}
            x={5 + i * pitch - (n % 5 ? 2 : 3)}
            width={n % 5 ? 4 : 6}
            y="0"
            height={height * (n % 5 ? 0.32 : n % 15 ? 0.58 : 1)}
            rx="2"
            fill={n === 0 ? signal : ivory}
            opacity={n % 5 ? 0.52 : 1}
          />
        );
      })}
    </svg>
  );
}
