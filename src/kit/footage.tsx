/** @jsxRuntime automatic */
/** @jsxImportSource preact */
import type { CSSProperties } from "preact";
import { ctId, useScene } from "./context.js";

export interface FootageProps {
  ct: string;
  /** A regular video file under the project's assets/ directory. Visuals only. */
  src: string;
  /** Scene-local start and length on the delivery timeline, in seconds. */
  at?: number;
  duration?: number;
  /** In-point in source seconds and positive playback speed. */
  offset?: number;
  rate?: number;
  /** Decode an alpha-bearing clip as RGBA PNGs. */
  alpha?: boolean;
  fit?: "cover" | "contain" | "fill";
  position?: string;
  class?: string;
  style?: CSSProperties;
}

/** Motion, masks, rounded windows and blend modes live on the outer element.
 * The inner image is sampled by frame number and never plays audio. */
export function Footage({ ct, src, at = 0, offset = 0, duration, rate = 1, alpha = false,
  fit = "cover", position = "50% 50%", class: cls, style }: FootageProps) {
  const scene = useScene();
  const length = duration ?? scene.duration - at;
  if (!/^[a-z][\w-]*$/.test(ct) || !/^assets\/(?:[\w-]+\/)*[\w-][\w. -]*\.(mp4|mov|webm)$/i.test(src))
    throw Error("Footage needs a local ct id and an MP4, MOV or WebM under assets/.");
  if (![at, offset, length, rate].every(Number.isFinite) || at < 0 || offset < 0 ||
      length <= 0 || at + length > scene.duration + 1e-6 || rate <= 0 || typeof alpha !== "boolean")
    throw Error("Footage needs a positive rate and duration, nonnegative offset and a window inside the scene.");
  return (
    <div data-ct={ctId(ct)} class={cls} data-layout-ignore
      style={{ position: "absolute", inset: 0, overflow: "hidden", ...style }}>
      <img alt="" data-ct-footage={JSON.stringify({ src, at, duration: length, offset, rate, alpha })}
        style={{ width: "100%", height: "100%", objectFit: fit, objectPosition: position }} />
    </div>
  );
}
