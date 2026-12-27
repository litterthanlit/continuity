import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildProject } from "../../build/build.js";
import { sourceHash } from "../../build/hash.js";
import { rel } from "../../paths.js";
import { launchPlan } from "../../spec/storyboard.js";
import { flagNums, requireSlug, UsageError } from "../lib/args.js";
import { screenshotHtml, withBrowser } from "../lib/browser.js";
import type { Command } from "../lib/command.js";
import { ffmpeg, probe, selectFrames } from "../lib/ffmpeg.js";
import { log } from "../lib/log.js";
import { emitResult } from "../lib/result.js";
import { digest, editorialHash, measureAudio, reviewFrames } from "../lib/review.js";
import { sheetHtml } from "../lib/sheet.js";
import { currentIteration, readFindings } from "../lib/store.js";
import { motion } from "./motion.js";

export const review: Command = {
  name: "review",
  summary: "Review encoded motion, audio, joins and mobile playback. Makes a draft if needed.",
  usage: "ct review <project> [--at 1.2,3.8]  inspect adjacent encoded frames at extra timestamps",
  flags: { at: "numbers" },
  positionals: 1,
  async run(a) {
    const slug = requireSlug(a);
    const it = currentIteration(slug);
    const editorial = editorialHash(slug);
    if (!it.record.gate?.ok) throw new Error("Run a passing full ct check before critique");
    const code = await motion.run(a);
    if (code) return code;
    const b = await buildProject(slug, { write: false });
    if (!b.ok || !b.timeline || b.hash !== it.record.hash) throw new Error("Project changed during review");
    const video = existsSync(join(it.dir, "render.mp4")) ? "render.mp4" : "render-draft.mp4";
    const file = join(it.dir, video);
    const checksum = digest(file);
    const info = await probe(file);
    const audio = await measureAudio(file);
    const energy = JSON.parse(readFileSync(join(it.dir, "motion.json"), "utf8")) as { spikes: number[]; deadZones: number[][] };
    const extra = flagNums(a, "at") ?? [];
    if (extra.some(t => t < 0 || t >= info.duration)) throw new UsageError("--at times must fall inside the film");
    const alerts: number[] = [];
    for (const f of readFindings(it.dir, "findings.json")) {
      if (!f.rule.startsWith("frame-") || f.time === undefined) continue;
      alerts.push(f.time);
      // Include the restored frame even when both frames of a flash were affected.
      if (f.rule === "frame-flash") alerts.push(f.time + 1 / info.fps);
    }
    for (const f of readFindings(it.dir, "render-findings.json")) {
      if (f.rule === "motion-flash" && f.time !== undefined && typeof f.data?.end === "number") {
        alerts.push(f.time, f.data.end);
      }
    }
    const frames = reviewFrames(b.timeline.scenes, info.fps, info.frames || Math.round(info.fps * info.duration),
      [...extra, ...alerts, ...energy.spikes, ...energy.deadZones.flat()], b.storyboard && launchPlan(b.storyboard));
    const dir = mkdtempSync(join(it.dir, "review-"));
    const filter = selectFrames(frames.map(f => f.n));
    const r = await ffmpeg(["-v", "error", "-i", file, "-vf", "select='" + filter + "',scale=390:-2", "-fps_mode", "vfr", "-q:v", "2", join(dir, "%d.jpg")]);
    if (r.code || !existsSync(join(dir, frames.length + ".jpg"))) throw new Error("Incomplete frame extraction " + r.stderr);
    const sheets: string[] = [];
    await withBrowser(async browser => {
      const aspect = info.width / info.height;
      const perPage = aspect < 1 ? 8 : 16;
      for (let i = 0; i < frames.length; i += perPage) {
        const image = join(dir, "sheet-" + (sheets.length + 1) + ".png");
        const cells = frames.slice(i, i + perPage).map((f, j) => ({ src: (i + j + 1) + ".jpg", time: f.time, label: "#" + f.n + " · " + f.label }));
        await screenshotHtml(sheetHtml({ title: slug + " · encoded frames", meta: b.hash + " · " + info.width + "×" + info.height + " · " + info.fps + " fps", cols: 4, cells, aspect }), image, { browser, width: 1568, baseDir: dir });
        sheets.push(image);
      }
    });
    const player = join(dir, "index.html");
    writeFileSync(player, `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Review · ${slug}</title><style>body{background:#121212;color:white;font:16px system-ui;margin:3vw}video{display:block;width:100%;max-height:76vh;margin:16px auto}button{padding:10px;margin:3px;cursor:pointer}</style>
<h2>${slug} · ${b.hash} · ${info.width}×${info.height}</h2><video controls playsinline src="../${video}"></video>
<button onclick="v.style.width='100%';v.muted=false;v.playbackRate=1;v.currentTime=0;v.play()">Play 1×</button>
<button onclick="v.style.width='min(390px,100%)';v.muted=true;v.playbackRate=1;v.currentTime=0;v.play()">Muted mobile</button>
<button onclick="step(-1)">−1 frame</button><button onclick="step(1)">+1 frame</button><output></output><p>
${b.timeline.scenes.map(s => `<button onclick="v.currentTime=${Math.max(0, s.start - 0.25)}">${s.scene}</button>`).join("")}
<script>const v=document.querySelector('video'),fps=${info.fps};function step(n){v.pause();v.currentTime=(Math.floor(v.currentTime*fps+0.001)+n+0.01)/fps}v.ontimeupdate=()=>document.querySelector('output').value=v.currentTime.toFixed(3)+' s'</script>`);
    if (sourceHash(slug).combined !== b.hash || editorial !== editorialHash(slug) || checksum !== digest(file)) throw new Error("Inputs changed during review");
    const data = { hash: b.hash, editorial, video, digest: checksum, width: info.width, height: info.height, audio, frames, player, sheets };
    writeFileSync(join(it.dir, "review.json"), JSON.stringify(data, null, 2));
    emitResult({ ...data, frames: frames.length, images: [join(it.dir, "motion.png"), ...sheets] });
    log([player, file, ...sheets].map(rel).join("\n"));
    log(audio.present ? audio.lufs + " LUFS · " + audio.truePeakDb + " dBTP" : "No audio stream");
    log("Review at 1× and muted on mobile. If playback is unavailable, record --playback sampled.");
    return 0;
  },
};
