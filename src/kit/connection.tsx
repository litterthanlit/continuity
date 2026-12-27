/** @jsxRuntime automatic */
/** @jsxImportSource preact */
import { ctId, useScene } from "./context.js";

/** A fraction of the endpoint's transformed bounding box. Default is its centre. */
export type Anchor = [number, number];
export interface ConnectionProps {
  ct: string;
  from: string;
  to: string;
  start?: Anchor;
  end?: Anchor;
  /** Signed sideways deflection at the midpoint, as a fraction of endpoint distance. */
  bend?: number;
  stroke?: string;
  strokeWidth?: number;
}

/** Place behind the subjects in a positioned overlay. Animate draw or opacity on ct. */
export function Connection({ ct, from, to, start = [0.5, 0.5], end = [0.5, 0.5], bend = 0, stroke = "currentColor", strokeWidth = 2 }: ConnectionProps) {
  const { width, height } = useScene();
  if (![ct, from, to].every(name => /^[a-z][\w-]*$/.test(name)) || new Set([ct, from, to]).size !== 3)
    throw Error("Connection needs three distinct local ids.");
  if (![start, end].every(point => Array.isArray(point) && point.length === 2 &&
      point.every(v => Number.isFinite(v) && v >= 0 && v <= 1)) ||
      !Number.isFinite(bend) || !Number.isFinite(strokeWidth) || strokeWidth <= 0)
    throw Error("Connection needs fractional anchors, finite bend and positive stroke width.");
  const spec = { from: ctId(from), to: ctId(to), start, end, bend };
  return (
    <svg data-layout-ignore width={width} height={height} fill="none" style={{ position: "absolute", left: 0, top: 0, overflow: "visible", pointerEvents: "none" }}>
      <path data-ct={ctId(ct)} data-ct-connection={JSON.stringify(spec)}
        pathLength="1" stroke-dasharray="1" stroke={stroke} stroke-width={strokeWidth} stroke-linecap="round" />
    </svg>
  );
}
