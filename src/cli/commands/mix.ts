import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, sep } from "node:path";
import { z } from "zod";
import { projectDir, rel } from "../../paths.js";
import { requireSlug } from "../lib/args.js";
import type { Command } from "../lib/command.js";
import { ffmpeg } from "../lib/ffmpeg.js";
import { log } from "../lib/log.js";
import { emitResult } from "../lib/result.js";
import { digest, measureAudio } from "../lib/review.js";

export const cueSheet = z.object({
  duration: z.number().positive().max(3600),
  targetLufs: z.number().min(-30).max(-10).default(-16),
  cues: z.array(z.object({
    src: z.string().regex(/^assets\/[\w ./-]+$/).refine(s => !s.includes("..")),
    role: z.enum(["music", "voice", "effect"]),
    at: z.number().nonnegative(),
    duration: z.number().positive(),
    gainDb: z.number().min(-60).max(12).default(0),
    caption: z.string().trim().min(1).max(500).optional(),
  }).strict()).min(1).max(64),
}).strict().refine(s => s.cues.every(c => c.at + c.duration <= s.duration + 1e-6), "A cue extends beyond the mix");

type Sheet = z.infer<typeof cueSheet>;

export function mixGraph(sheet: Sheet) {
  const graph = sheet.cues.map((c, i) =>
    `[${i}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=duration=${c.duration},asetpts=PTS-STARTPTS,volume=${c.gainDb}dB,adelay=${Math.round(c.at * 48000)}S:all=1,apad=whole_dur=${sheet.duration}[c${i}]`);
  const lanes: string[] = [];
  for (const role of ["voice", "music", "effect"]) {
    const inputs = sheet.cues.flatMap((c, i) => c.role === role ? ["[c" + i + "]"] : []);
    if (!inputs.length) continue;
    graph.push(inputs.join("") + "amix=inputs=" + inputs.length + ":normalize=0[" + role + "]");
    lanes.push("[" + role + "]");
  }
  if (lanes.includes("[music]") && lanes.includes("[voice]")) {
    graph.push("[voice]asplit[vo][key]", "[music][key]sidechaincompress=threshold=0.03:ratio=6:attack=15:release=280[bed]");
    lanes.splice(0, 2, "[vo]", "[bed]");
  }
  graph.push(lanes.join("") + `amix=inputs=${lanes.length}:normalize=0,atrim=duration=${sheet.duration},loudnorm=I=${sheet.targetLufs}:TP=-1.5:LRA=11,aresample=48000[out]`);
  return graph.join(";");
}

export function captions(sheet: Sheet) {
  const time = (t: number) => new Date(Math.round(t * 1000)).toISOString().slice(11, 23);
  return "WEBVTT\n\n" + sheet.cues.filter(c => c.caption).sort((a, b) => a.at - b.at)
    .map(c => time(c.at) + " --> " + time(c.at + c.duration) + "\n" + c.caption!.replace(/\s+/g, " ").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") + "\n\n").join("");
}

export const mix: Command = {
  name: "mix",
  summary: "Build a normalized soundtrack with voice ducking, effects and WebVTT from sound.json.",
  usage: "ct mix <project>",
  async run(a) {
    const dir = realpathSync(projectDir(requireSlug(a)));
    const sheet = cueSheet.parse(JSON.parse(readFileSync(join(dir, "sound.json"), "utf8")));
    const assets = join(dir, "assets");
    mkdirSync(assets, { recursive: true });
    if (realpathSync(assets) !== assets) throw new Error("Assets must be local");
    const inputs = sheet.cues.flatMap(c => {
      const file = realpathSync(join(dir, c.src));
      if (!file.startsWith(assets + sep)) throw new Error("Audio must be inside assets");
      return ["-i", file];
    });
    const output = join(assets, "mix.wav");
    const subtitles = join(assets, "mix.vtt");
    // Never overwrite an artist's existing asset. Move old exports before remaking a mix.
    if (existsSync(output) || existsSync(subtitles)) throw new Error("Move existing assets/mix.wav and mix.vtt before exporting");
    const r = await ffmpeg(["-n", "-v", "error", ...inputs, "-filter_complex", mixGraph(sheet), "-map", "[out]", "-c:a", "pcm_s24le", output]);
    if (r.code) throw new Error(r.stderr);
    writeFileSync(subtitles, captions(sheet), { flag: "wx" });
    const audio = await measureAudio(output);
    emitResult({ output, subtitles, audio, digest: digest(output) });
    log(`${rel(output)} · ${rel(subtitles)} · ${audio.lufs} LUFS · ${audio.truePeakDb} dBTP\nUse music.src = "assets/mix.wav" in the storyboard. Check beat timing against the finished mix.`);
    return 0;
  },
};
