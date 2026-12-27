import { execFileSync } from "node:child_process";
import { renameSync } from "node:fs";
import { join } from "node:path";
import type { ConceptSet } from "../../spec/concepts.js";
import { UsageError } from "./args.js";

const ffmpeg = process.env.HYPERFRAMES_FFMPEG_PATH || "ffmpeg";
const ffprobe = process.env.HYPERFRAMES_FFPROBE_PATH || "ffprobe";
const pixels = 64 * 36;

// Compare changes at the same place and time, independent of static branding and
// overall contrast. This catches re-encodes and simple recolours. A critic still
// has to decide whether two different movies are telling the same story.
function motion(samples: Buffer, name: string) {
  const values = new Float32Array(samples.length);
  let energy = 0, changes = 0;
  for (let i = pixels; i < samples.length; i++) {
    const delta = samples[i] - samples[i - pixels];
    if (Math.abs(delta) < 6) continue;
    values[i] = delta;
    energy += delta * delta;
    changes++;
  }
  if (changes < pixels * 0.03) throw new UsageError(name + " needs a visible moving interaction.");
  const length = Math.sqrt(energy);
  return values.map(v => v / length);
}

/** Only run on disposable copies. Strip container tags, chapters and supplemental
 * H.264 metadata before embedding the video or handing it to a reviewer. */
export function inspectStudies(dir: string, set: ConceptSet) {
  const [w, h] = set.aspect.split(":").map(Number);
  const seen: Float32Array[] = [];
  let first = 0;
  return set.routes.map(route => {
    const name = route.clip;
    const input = ["-v", "error", "-protocol_whitelist", "file,pipe", "-f", "mov", "-i", join(dir, name)];
    function run(program: string, args: string[]) {
      try {
        return execFileSync(program, [...input, ...args], {
          stdio: ["ignore", "pipe", "pipe"], timeout: 20_000, maxBuffer: 4 * 1024 * 1024,
        });
      } catch {
        throw new UsageError("Cannot decode " + name + ". Check FFmpeg and supply a playable H.264 MP4.");
      }
    }
    const { streams, format } = JSON.parse(run(ffprobe, ["-show_streams", "-show_format", "-of", "json"]).toString());
    const s = streams?.[0];
    const duration = Number(s?.duration);
    const [n, d] = String(s?.avg_frame_rate).split("/").map(Number);
    const fps = n / d;
    if (streams?.length !== 1 || s.codec_type !== "video" || s.codec_name !== "h264" || s.pix_fmt !== "yuv420p" ||
        s.width * h !== s.height * w || Math.max(s.width, s.height) > 3840 ||
        !["1:1", "N/A", undefined].includes(s.sample_aspect_ratio) ||
        s.side_data_list?.some((v: { rotation?: number }) => v.rotation) ||
        !(duration >= 2 && duration <= 8 && fps >= 12 && fps <= 60 &&
          Math.abs(Number(format.duration) - duration) <= 1 / fps && Math.abs(Number(s.start_time)) < 1 / fps))
      throw new UsageError(name + " must be a silent 2–8 second H.264 MP4, square pixels, yuv420p, 12–60 fps, " + set.aspect + ".");
    if (first && Math.abs(first - duration) > 1 / 60) throw new UsageError("Give all three studies the same runtime.");
    first ||= duration;
    if (route.posterAt >= duration) throw new UsageError(name + " needs a poster time inside the study.");
    const clean = join(dir, name + ".clean");
    run(ffmpeg, ["-n", "-map", "0:v:0", "-map_metadata", "-1", "-map_metadata:s:v", "-1", "-map_chapters", "-1",
      "-c:v", "copy", "-bsf:v", "filter_units=remove_types=6", "-movflags", "+faststart", "-f", "mp4", clean]);
    renameSync(clean, join(dir, name));
    const samples = run(ffmpeg, ["-xerror", "-t", "8", "-vf", "fps=8,scale=64:36:flags=area,format=gray", "-f", "rawvideo", "-"]);
    if (Math.abs(samples.length / pixels - duration * 8) > 1) throw new UsageError("Incomplete motion test in " + name);
    const signature = motion(samples, name);
    if (seen.some(other => Math.abs(signature.reduce((sum, v, i) => sum + v * (other[i] ?? 0), 0)) > 0.99))
      throw new UsageError(name + " repeats another study's motion. Test a different interaction.");
    seen.push(signature);
    const poster = run(ffmpeg, ["-ss", String(route.posterAt), "-frames:v", "1", "-vf",
      "scale=960:960:force_original_aspect_ratio=decrease", "-q:v", "2", "-f", "image2pipe", "-vcodec", "mjpeg", "-"]);
    if (!poster.length) throw new UsageError("No frame at posterAt in " + name + ". Choose an earlier time.");
    return poster;
  });
}
