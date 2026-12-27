import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { inBoard } from "../../spec/storyboard.js";
import { z } from "zod";
import { projectDir, rel } from "../../paths.js";
import { flagStr, requireSlug } from "../lib/args.js";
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
  usage: "ct mix <project> [--sheet sound.json] [--out assets/mix.wav]",
  flags: { sheet: "string", out: "string" },
  positionals: 1,
  async run(a) {
    const dir = realpathSync(projectDir(requireSlug(a)));
    const sheetName = flagStr(a, "sheet") ?? "sound.json";
    const guard = (file:string) => {
      if (inBoard(relative(dir,file).split(sep).join("/"))) throw new Error(sheetName+" cannot come from board/; keep it beside storyboard.json");
    };
    guard(resolve(dir,sheetName));
    const sheetPath = realpathSync(resolve(dir,sheetName));
    guard(sheetPath);
    if (!sheetPath.startsWith(dir + sep)) throw new Error("Cue sheet must be inside the project");
    const sheet = cueSheet.parse(JSON.parse(readFileSync(sheetPath, "utf8")));
    const assets = join(dir, "assets");
    mkdirSync(assets, { recursive: true });
    if (realpathSync(assets) !== assets) throw new Error("Assets must be local");
    const inputs = sheet.cues.flatMap(c => {
      const file = realpathSync(join(dir, c.src));
      if (!file.startsWith(assets + sep)) throw new Error("Audio must be inside assets");
      return ["-i", file];
    });
    const outRel = flagStr(a, "out") ?? "assets/mix.wav";
    if (!/^assets\/[\w ./-]+\.wav$/i.test(outRel) || outRel.includes("..")) throw new Error("Output must be a .wav inside assets");
    const output = resolve(dir, outRel);
    mkdirSync(dirname(output), { recursive: true });
    const outDirReal = realpathSync(dirname(output));
    if (outDirReal !== assets && !outDirReal.startsWith(assets + sep)) throw new Error("Output must be inside assets");
    const subtitles = output.replace(/\.wav$/i, ".vtt");
    // Never overwrite an artist's existing asset. Move old exports before remaking a mix.
    if (existsSync(output) || existsSync(subtitles)) throw new Error(`Move existing ${rel(output)} and ${rel(subtitles)} before exporting`);
    const r = await ffmpeg(["-n", "-v", "error", ...inputs, "-filter_complex", mixGraph(sheet), "-map", "[out]", "-c:a", "pcm_s24le", output]);
    if (r.code) throw new Error(r.stderr);
    writeFileSync(subtitles, captions(sheet), { flag: "wx" });
    const audio = await measureAudio(output);
    emitResult({ output, subtitles, audio, digest: digest(output) });
    log(`${rel(output)} · ${rel(subtitles)} · ${audio.lufs} LUFS · ${audio.truePeakDb} dBTP\nUse music.src = "${outRel}" in the storyboard or campaign cut. Check beat timing against the finished mix.`);
    return 0;
  },
};
