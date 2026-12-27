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
import type { Finding } from "../../spec/findings.js";
import { UsageError } from "./args.js";
import { artFile, boardView, loadBoard, type Boards, type BoardView } from "./board.js";
import { boardPage, type PanelPicture } from "./board-page.js";
import { screenshotHtml } from "./browser.js";
import { captureFrames } from "./frames.js";
import { digest, editorialHash } from "./review.js";
import { withStateLock } from "./store.js";
import { keyTimes } from "./times.js";

export interface BoardArtifact {
  slug: string;
  id: string;
  dir: string;
  view: BoardView;
  panels: PanelPicture[];
  digest: string;
}

function identity(slug: string, cut?: number, aspect?: string) {
  const hash = createHash("sha256").update(JSON.stringify([sourceHash(slug).combined, editorialHash(slug), cut, aspect, DRAW_VERSION]));
  treeHash(hash, join(projectDir(slug), "board"));
  return hash.digest("hex");
}

function treeHash(hash: ReturnType<typeof createHash>, root: string) {
  function visit(path: string) {
    const stat = lstatSync(path);
    if (stat.isDirectory()) for (const name of readdirSync(path).sort()) visit(join(path, name));
    else if (stat.isFile()) hash.update(JSON.stringify([relative(root, path).replaceAll("\\", "/"), stat.size])).update(readFileSync(path));
    else throw Error("Only regular files and directories are allowed in a board snapshot: " + path);
  }
  if (lstatSync(root, { throwIfNoEntry: false })) visit(root);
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

export function boardArt(slug: string, name: string) {
  const file = artFile(projectDir(slug), name);
  if (!file) throw Error("Missing board/art/" + name);
  const ext = extname(name).slice(1);
  return "data:image/" + (ext === "svg" ? "svg+xml" : ext === "jpg" ? "jpeg" : ext) + ";base64," + readFileSync(file).toString("base64");
}

async function draw(slug: string, v: BoardView, dir: string, outDir: string, findings: Finding[]) {
  const {
    storyboard: sb,
    aspect,
    board: { fps },
  } = v;
  const root = projectDir(slug);
  const built = (id: string) => existsSync(join(root, "scenes", id + ".tsx"));
  const art = (name: string) => boardArt(slug, name);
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

type Capture = NonNullable<Awaited<ReturnType<typeof draw>>>["panels"][number];
interface Manifest {
  id: string;
  inputs: string;
  seconds: number | null;
  aspect: Aspect;
  fps: number;
  frames: number;
  findings: Finding[];
  panels: Capture[];
  dir: ".";
  image: "board.png";
  page: "index.html";
  ok: boolean;
}

// Bind the exact evidence the viewer and critic can open. Relative paths keep
// the record stable across checkouts. Never follow a filename from unchecked JSON.
function evidence(dir: string, view: Manifest) {
  const hash = createHash("sha256").update(JSON.stringify(view));
  treeHash(hash, join(dir, "source"));
  const images = view.panels.flatMap((p) => p.images);
  if (images.length && !lstatSync(join(dir, "frames")).isDirectory()) throw Error("Invalid board frames directory");
  if (images.some((name) => !/^frames\/(pose|built)-\d+\.\d{3}\.png$/.test(name))) throw Error("Unexpected storyboard image path");
  for (const name of ["board.png", "index.html", ...images]) {
    const file = join(dir, name);
    if (!lstatSync(file).isFile()) throw Error("Invalid board evidence file");
    hash.update(digest(file));
  }
  return hash.digest("hex");
}

function verify(dir: string) {
  const path = join(dir, "view.json");
  if (!lstatSync(dir).isDirectory() || !lstatSync(path).isFile()) throw Error("Expected a regular board snapshot");
  const { digest: saved, ...view } = JSON.parse(readFileSync(path, "utf8")) as Manifest & { digest: string };
  if (view.page !== "index.html" || view.image !== "board.png" || evidence(dir, view) !== saved)
    throw Error("Storyboard evidence changed. Move the damaged snapshot aside and run ct board again.");
  return { ...view, digest: saved };
}

export function assertCurrent(artifact: BoardArtifact): void {
  const { slug, view, dir } = artifact;
  const snapshot = verify(dir);
  if (!snapshot.ok || snapshot.digest !== artifact.digest || snapshot.inputs !== identity(slug, view.seconds, view.aspect))
    throw Error("The storyboard changed during review. Reopen it before continuing.");
}

function boardsDir(slug: string) {
  const root = join(stateDir(slug), "boards");
  for (const path of [stateDir(slug), root]) {
    const info = lstatSync(path, { throwIfNoEntry: false });
    if (info && !info.isDirectory()) throw Error("Board storage must be a real directory");
  }
  return root;
}

/** Late feedback can explicitly target an earlier snapshot, even after a shot is removed. */
export function pastBoard(slug: string, target: string) {
  if (!/^[a-f0-9]{64}$/.test(target)) throw new UsageError("Use the full board digest printed by ct board");
  const root = boardsDir(slug);
  for (const id of existsSync(root) ? readdirSync(root) : []) {
    if (!/^[a-f0-9]{8}$/.test(id)) continue;
    const dir = join(root, id);
    const file = join(dir, "view.json");
    if (!lstatSync(dir).isDirectory() || !lstatSync(file, { throwIfNoEntry: false })?.isFile()) continue;
    try {
      if (JSON.parse(readFileSync(file, "utf8")).digest !== target) continue;
    } catch {
      continue;
    }
    const saved = verify(dir);
    if (saved.id === id && saved.ok && saved.digest === target) return saved;
  }
  throw new UsageError("No matching storyboard snapshot for this project");
}

/** Only reopen evidence here. A comparison must never redraw a changed board. */
export function currentBoardSnapshot(slug: string, target: string) {
  const saved = pastBoard(slug, target);
  if (saved.inputs !== identity(slug, saved.seconds ?? undefined, saved.aspect))
    throw new UsageError("The board has changed. Run ct animatic --drawn again and compare the new digest.");
  return saved;
}

type Result = { findings: Finding[]; artifact?: BoardArtifact; snapshot?: ReturnType<typeof verify> };
export async function prepareBoard(slug: string, cut?: number, aspect?: string): Promise<Result> {
  let initial: string;
  try {
    initial = identity(slug);
  } catch (e) {
    const issue: Finding = { source: "schema", severity: "error", rule: "board", message: (e as Error).message };
    return { findings: [issue] };
  }
  const data = await loadBoard(slug),
    { findings } = data;
  if (!data.views.length || findings.some((f) => f.severity === "error" && f.rule === "board" && !f.data?.views)) return { findings };
  const v = select(slug, data, cut, aspect);
  if (findings.some((f) => blocks(f, v))) return { findings };
  const inputs = identity(slug, v.seconds, v.aspect),
    id = inputs.slice(0, 8);
  const root = boardsDir(slug),
    dir = join(root, id);
  function finish(): Result {
    const snapshot = verify(dir);
    if (initial !== identity(slug) || inputs !== snapshot.inputs) throw Error("Board inputs changed. Run ct board again.");
    const panels = v.board.panels.map((p, i) => {
      const captured = snapshot.panels[i];
      if (p.id !== captured?.id || p.rev !== captured.rev || p.from !== captured.from || p.to !== captured.to)
        throw Error("Board panels changed. Run ct board again.");
      return { ...p, ...captured };
    });
    return { findings: snapshot.findings, snapshot, artifact: { slug, id, dir, view: v, panels, digest: snapshot.digest } };
  }
  // Reopen the precise evidence. Never overwrite an earlier successful drawing.
  if (existsSync(join(dir, "view.json"))) {
    const cached = finish();
    if (cached.snapshot?.ok) return cached;
  }
  mkdirSync(root, { recursive: true });
  const tmp = mkdtempSync(join(root, ".drawing-")),
    outDir = buildDir(slug + "~board-" + id + "-" + process.pid);
  try {
    const drawn = await draw(slug, v, tmp, outDir, findings);
    if (!drawn) return { findings };
    const { panels, failed } = drawn;
    for (const name of ["storyboard.json", "campaign.json", "board"]) {
      const path = join(projectDir(slug), name);
      if (existsSync(path)) cpSync(path, join(tmp, "source", name), { recursive: true });
    }
    const view: Manifest = {
      id,
      inputs,
      fps: v.board.fps,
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
    writeFileSync(join(tmp, "view.json"), JSON.stringify({ ...view, digest: evidence(tmp, view) }, null, 2));
    if (initial !== identity(slug)) throw Error("the project changed while the board was drawn. Run it again");
    // Serialize only publication, never the browser run. Two retries of a
    // failed draft must not let one writer replace the other's good pictures.
    withStateLock(slug, () => {
      if (existsSync(join(dir, "view.json"))) {
        const previous = verify(dir);
        if (previous.inputs !== inputs) throw Error("Conflicting board snapshot. Keep the existing evidence.");
        if (previous.ok) return;
        renameSync(dir, tmp + "-failed");
      }
      renameSync(tmp, dir);
    });
    rmSync(tmp + "-failed", { recursive: true, force: true });
    return finish();
  } finally {
    rmSync(outDir, { recursive: true, force: true });
    rmSync(tmp, { recursive: true, force: true });
  }
}

export async function boardArtifact(slug: string, cut?: number, aspect?: string): Promise<BoardArtifact> {
  const { artifact, snapshot, findings } = await prepareBoard(slug, cut, aspect);
  if (!artifact || !snapshot?.ok) throw Error(findings.map((f) => f.message).join("\n") || "Storyboard could not be drawn");
  return artifact;
}
