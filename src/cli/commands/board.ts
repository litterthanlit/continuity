import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { extname, join, relative } from "node:path";
import { drawPose, DRAW_VERSION } from "../../board/draw.js";
import { buildProject } from "../../build/build.js";
import { sourceHash } from "../../build/hash.js";
import type { SceneDefinition } from "../../index.js";
import { buildDir, projectDir, stateDir } from "../../paths.js";
import { ASPECTS, firstFrame, type Aspect, type Storyboard } from "../../spec/storyboard.js";
import { formatFindings, type Finding } from "../../spec/findings.js";
import { flagNum, flagStr, requireSlug, UsageError } from "../lib/args.js";
import { artFile, boardView, loadBoard, type Boards, type BoardView } from "../lib/board.js";
import { boardPage, type PanelPicture } from "../lib/board-page.js";
import { screenshotHtml } from "../lib/browser.js";
import type { Command } from "../lib/command.js";
import { captureFrames } from "../lib/frames.js";
import { log } from "../lib/log.js";
import { emitResult } from "../lib/result.js";
import { keyTimes } from "../lib/times.js";

function identity(slug: string, cut?: number, aspect?: string) {
  const hash = createHash("sha256").update(JSON.stringify([sourceHash(slug).combined, cut, aspect, DRAW_VERSION]));
  const root = join(projectDir(slug), "board");
  function visit(path: string) {
    const stat = lstatSync(path);
    if (stat.isDirectory()) for (const name of readdirSync(path).sort()) visit(join(path, name));
    else if (stat.isFile()) hash.update(JSON.stringify([relative(root, path), stat.size])).update(readFileSync(path));
    else throw Error("Only regular files and directories are allowed in board/: " + path);
  }
  if (lstatSync(root, { throwIfNoEntry: false })) visit(root);
  return hash.digest("hex").slice(0, 8);
}

function select(slug: string, data: Boards, cut?: number, requested?: string) {
  const [film] = data.views;
  if (requested !== undefined && !Object.hasOwn(ASPECTS, requested)) throw new UsageError("Choose " + Object.keys(ASPECTS).join(", "));
  const aspect = requested as Aspect | undefined;
  if (cut === undefined) {
    if (!aspect || aspect === film.aspect) return film;
    const sb = structuredClone(film.storyboard);
    sb.format.aspect = aspect;
    return boardView(slug, data, sb, film.music);
  }
  const choices = data.views.filter((v) => v.seconds === cut);
  if (!choices.length)
    throw new UsageError(
      "Unknown cut " + cut + ". Available cuts: " + ([...new Set(data.views.slice(1).map((v) => v.seconds))].join(", ") || "none"),
    );
  const v = choices.find((v) => v.aspect === (aspect ?? film.aspect));
  if (!v && aspect) throw new UsageError("Choose a campaign shape: " + choices.map((v) => v.aspect).join(", "));
  return v ?? choices[0];
}

function blocks(f: Finding, v: BoardView) {
  if (f.severity !== "error" || f.rule === "music") return false;
  const pairs = f.data?.views as { aspect: Aspect; seconds: number | null }[] | undefined;
  return !pairs || pairs.some((p) => p.aspect === v.aspect && p.seconds === (v.seconds ?? null));
}

async function draw(slug: string, v: BoardView, dir: string, outDir: string, findings: Finding[]) {
  const {
    storyboard: sb,
    aspect,
    board: { fps },
  } = v;
  const root = projectDir(slug);
  const built = (id: string) => existsSync(join(root, "scenes", id + ".tsx"));
  const art = (name: string) => {
    const file = artFile(root, name);
    if (!file) throw Error("Missing board/art/" + name);
    const ext = extname(name).slice(1);
    return "data:image/" + (ext === "svg" ? "svg+xml" : ext === "jpg" ? "jpeg" : ext) + ";base64," + readFileSync(file).toString("base64");
  };
  const panels: PanelPicture[] = v.board.panels.map((p) => ({
    ...p,
    images: [],
    picture: p.status === "drawn" ? "Drawn" : built(p.scene) ? "Built frame" : p.status === "rough" ? "Rough position" : "No picture yet",
  }));
  const poses = panels.flatMap((p) => (p.picture === "Built frame" ? [] : p.poses.map((f) => ({ p, f }))));
  const stills = new Map<string, SceneDefinition>();
  poses.forEach(({ f }, i) => stills.set("pose-" + (i + 1), drawPose(f, ASPECTS[aspect], art)));
  const empty = drawPose({ items: {}, at: 0, frame: 0, time: 0 }, ASPECTS[aspect], art);
  const standins = new Map(sb.scenes.filter((s) => !built(s.id)).map((s) => [s.id, empty]));
  let failed = false;
  async function capture(film: Storyboard, isBuilt: boolean) {
    const build = await buildProject(slug, {
      outDir,
      draft: { storyboard: film, scenes: isBuilt ? standins : stills, music: isBuilt ? v.music : undefined },
    });
    for (const f of build.findings) {
      const scene = f.scene ?? f.element?.split(".")[0];
      const affected = isBuilt ? panels.filter((p) => p.scene === scene) : [poses[Number(scene?.split("-")[1]) - 1]?.p].filter(Boolean);
      findings.push(!isBuilt && affected.length ? { ...f, scene: affected[0].scene, message: affected[0].id + ": " + f.message } : f);
      if (f.severity !== "error") continue;
      if (!affected.length) return false;
      for (const p of affected) {
        p.picture = "This scene has an error";
        p.images = [];
      }
      failed = true;
    }
    if (!build.timeline) return false;
    const jobs: { p: PanelPicture; t: number }[] = [];
    if (isBuilt) {
      const times = keyTimes(build);
      for (const p of panels.filter((p) => p.picture === "Built frame")) {
        const settled = firstFrame(times.find((t) => t.scene === p.scene)!.t, fps);
        const frame = settled >= p.from && settled <= p.to ? settled : Math.floor((p.from + p.to) / 2);
        p.builtFrame = frame;
        jobs.push({ p, t: Math.ceil((frame * 1000) / fps) / 1000 });
      }
    } else
      poses.forEach(({ p }, i) => {
        if (p.picture !== "This scene has an error") jobs.push({ p, t: i + 0.5 });
      });
    const frames = await captureFrames(
      slug,
      jobs.map((j) => j.t),
      join(dir, "frames"),
      isBuilt ? "built" : "pose",
      outDir,
    );
    const files = new Map(frames.map((f) => [f.t, relative(dir, f.file).replaceAll("\\", "/")]));
    for (const { p, t } of jobs) {
      const file = files.get(t);
      if (!file) throw Error("Missing board capture at " + t);
      p.images.push(file);
    }
    return true;
  }
  if (poses.length) {
    const film: Storyboard = {
      title: sb.title,
      type: sb.type,
      theme: sb.theme,
      register: sb.register,
      format: { aspect, fps: sb.format.fps },
      scenes: [...stills.keys()].map((id) => ({ id, duration: 1, intent: "Board pose", beats: [], elements: [], text: {} })),
    };
    if (!(await capture(film, false))) return;
  }
  if (panels.some((p) => p.picture === "Built frame") && !(await capture(sb, true))) return;
  const html = boardPage({ ...v.board, title: sb.title, panels });
  writeFileSync(join(dir, "index.html"), html);
  await screenshotHtml(html, join(dir, "board.png"), { width: 1568, baseDir: dir });
  return {
    failed,
    panels: panels.map(({ id, scene, status, picture, from, to, rev, images, builtFrame }) => ({
      id,
      scene,
      status,
      picture,
      from,
      to,
      rev,
      images,
      builtFrame,
    })),
  };
}

export const board: Command = {
  name: "board",
  summary: "Draw an offline storyboard and sheet before building scenes.",
  usage: "ct board <project> [--cut 15] [--aspect 9:16]",
  flags: { cut: "number", aspect: "string" },
  positionals: 1,
  async run(a) {
    const slug = requireSlug(a),
      cut = flagNum(a, "cut"),
      aspect = flagStr(a, "aspect");
    let initial: string;
    try {
      initial = identity(slug);
    } catch (e) {
      const issue: Finding = { source: "schema", severity: "error", rule: "board", message: (e as Error).message };
      emitResult({ ok: false, findings: [issue] });
      log(formatFindings([issue]));
      return 1;
    }
    const data = await loadBoard(slug),
      { findings } = data;
    function stop() {
      log(formatFindings(findings));
      emitResult({ findings, ok: false });
      return 1;
    }
    if (!data.views.length || findings.some((f) => f.severity === "error" && f.rule === "board" && !f.data?.views)) return stop();
    const v = select(slug, data, cut, aspect);
    if (findings.some((f) => blocks(f, v))) return stop();
    const id = identity(slug, v.seconds, v.aspect);
    const root = join(stateDir(slug), "boards"),
      dir = join(root, id);
    mkdirSync(root, { recursive: true });
    const tmp = mkdtempSync(join(root, ".drawing-")),
      outDir = buildDir(slug + "~board-" + id + "-" + process.pid);
    try {
      const drawn = await draw(slug, v, tmp, outDir, findings);
      if (!drawn) return stop();
      const { panels, failed } = drawn;
      for (const name of ["storyboard.json", "campaign.json", "board"]) {
        const path = join(projectDir(slug), name);
        if (existsSync(path)) cpSync(path, join(tmp, "source", name), { recursive: true });
      }
      const view = {
        id,
        seconds: v.seconds ?? null,
        aspect: v.aspect,
        frames: v.board.frames,
        findings,
        panels,
        dir: ".",
        image: "board.png",
        page: "index.html",
        ok: !failed,
      };
      writeFileSync(join(tmp, "view.json"), JSON.stringify(view, null, 2));
      if (initial !== identity(slug)) throw Error("the project changed while the board was drawn. Run it again");
      // Same id means identical input. A concurrent publisher may win this rename.
      const previous = tmp + "-old";
      try {
        renameSync(dir, previous);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      }
      try {
        renameSync(tmp, dir);
      } catch (e) {
        if (!existsSync(join(dir, "view.json"))) {
          if (existsSync(previous)) renameSync(previous, dir);
          throw e;
        }
      }
      rmSync(previous, { recursive: true, force: true });
      const page = join(dir, view.page),
        image = join(dir, view.image);
      emitResult({ ...view, dir, page, image, panels: panels.map((p) => ({ ...p, images: p.images.map((f) => join(dir, f)) })) });
      if (findings.length) log(formatFindings(findings));
      for (const p of panels) log(p.id + " · " + p.status + " · " + p.picture + " · frames " + p.from + "–" + p.to);
      log(page);
      log(image);
      return failed ? 1 : 0;
    } finally {
      rmSync(outDir, { recursive: true, force: true });
      rmSync(tmp, { recursive: true, force: true });
    }
  },
};
