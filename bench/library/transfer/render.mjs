// From the repo root, use node --import tsx bench/library/transfer/render.mjs [--plan] [noctra|papira]
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { selectLibrary } from "../../../src/cli/lib/library.js";

const dir = import.meta.dirname;
const root = resolve(dir, "../../..");
const args = process.argv.slice(2);
const planOnly = args.includes("--plan");
const all = ["noctra", "papira"];
const requested = args.filter(a => a !== "--plan");
if (requested.some(a => !all.includes(a))) throw Error("Choose noctra or papira.");
const jobs = [];

for (const brand of requested.length ? requested : all) {
  for (const enabled of [false, true]) {
    const studies = await selectLibrary({ tags: ["control", "tracking"], enabled });
    const study = studies.find(s => s.id === "studio/tempo-turn" && s.outcome === "reference");
    if (enabled && !study) throw Error("The Tempo reference is unavailable. Leave its treatment out of the comparison.");
    if (!enabled && studies.length) throw Error("The control must have no references.");
    const slug = brand + (enabled ? "-on" : "-off");
    // Authored transfer exercise. The citation selects the alternate camera
    // treatment, leaving the artwork, interaction and delivery clock identical.
    const cite = study ? { id: study.id, from: study.from, to: study.to, fps: study.fps, principle: study.principle } : null;
    jobs.push({ brand, slug, cite });
  }
}
console.log(JSON.stringify(jobs, null, 2));

function makeFilm({ slug, brand, cite }) {
  const temp = mkdtempSync(join(tmpdir(), "ct-study-"));
  function ct(...args) {
    execFileSync(process.execPath, [join(root, "bin/ct.mjs"), ...args], {
      env: { ...process.env, CT_ROOT: temp }, cwd: root, stdio: "inherit",
    });
  }
  try {
    ct("init", "--no-claude");
    const project = join(temp, "projects", slug);
    for (const folder of ["lib", "scenes"]) mkdirSync(join(project, folder), { recursive: true });
    copyFileSync(join(dir, brand + ".tsx"), join(project, "lib", "shot.tsx"));
    writeFileSync(join(project, "scenes", "proof.tsx"),
      "import { shot } from '../lib/shot.js'; export default shot(" + Boolean(cite) + ");\n");
    writeFileSync(join(project, "storyboard.json"), JSON.stringify({
      title: brand, format: { aspect: "16:9", fps: 30 },
      scenes: [{ id: "proof", duration: 4, intent: "One precise move and its result.", text: {} }],
    }) + "\n");
    ct("check", slug);
    ct("render", slug, "--workers", "2");
    const file = join(temp, slug + ".mp4");
    const encoded = join(temp, "out", slug, "latest.mp4");
    for (const crf of [20, 22, 24]) {
      execFileSync(process.env.HYPERFRAMES_FFMPEG_PATH || "ffmpeg", [
        "-y", "-v", "error", "-i", encoded, "-vf", "scale=1280:720:flags=lanczos", "-pix_fmt", "yuv420p",
        "-c:v", "libx264", "-threads", "3", "-crf", String(crf), "-an", "-movflags", "+faststart", file,
      ]);
      if (statSync(file).size <= 1_000_000) {
        copyFileSync(file, join(dir, slug + ".mp4"));
        return;
      }
    }
    throw Error(slug + " exceeded the study size budget.");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

if (!planOnly) for (const job of jobs) makeFilm(job);
