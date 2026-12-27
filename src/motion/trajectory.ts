import type { PropName } from "./types.js";

/** Geometry lives on a normal move. Each animated channel still has explicit endpoints. */
export type Trajectory =
  | { kind: "orbit"; center: [number, number]; radius: [number, number]; phase: number; sweep: number; depth?: number; stack?: number }
  | { kind: "arc"; bend: [number, number] };

export type Orbit = Extract<Trajectory, { kind: "orbit" }>;

/** Positive angles travel clockwise in screen coordinates. Keep the face upright. */
export function orbitPose(path: Orbit, progress: number) {
  const angle = ((path.phase + path.sweep * progress) * Math.PI) / 180;
  const near = Math.sin(angle);
  return {
    x: path.center[0] + path.radius[0] * Math.cos(angle),
    y: path.center[1] + path.radius[1] * near,
    ...(path.depth === undefined ? {} : { scale: 1 + near * path.depth }),
    ...(path.stack === undefined ? {} : { layer: path.stack + near * 100 }),
  };
}

/** A continuous channel sampler. Used for position, shutter speed and deformation alike. */
export function projection(path: Trajectory, prop: PropName, from: number, to: number) {
  if (path.kind === "arc") {
    if (prop !== "x" && prop !== "y") return;
    const offset = path.bend[prop === "x" ? 0 : 1];
    return (p: number) => from + (to - from) * p + 4 * offset * p * (1 - p);
  }
  if (prop === "x" || prop === "y" || prop === "layer" || prop === "scale")
    return (p: number) => orbitPose(path, p)[prop]!;
}
