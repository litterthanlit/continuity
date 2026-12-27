import { UsageError } from "./args.js";

export function outputResolution(value = "native", format = "mp4") {
  if (value !== "native" && value !== "4k") throw new UsageError("--resolution must be native or 4k");
  if (value === "4k" && format === "gif") throw new UsageError("4k is for video output. Choose mp4, mov or webm.");
  return value;
}

/** Preserve CSS layout and capture at double pixel density via HyperFrames.
 * Its square preset is 2160 × 2160, so never present it as a 4K master. */
export function deliverySize(frame: { width: number; height: number }, resolution: ReturnType<typeof outputResolution>) {
  const { width, height } = frame;
  if (resolution === "native") return { width, height, flags: [] as string[], suffix: "" };
  const preset = width === 1920 && height === 1080 ? "landscape-4k" :
    width === 1080 && height === 1920 ? "portrait-4k" : undefined;
  if (!preset) throw new UsageError("--resolution 4k needs a 16:9 or 9:16 composition");
  return { width: width * 2, height: height * 2, flags: ["--resolution", preset], suffix: "-4k" };
}
