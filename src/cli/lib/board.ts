import { existsSync, lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { loadStoryboard } from "../../build/build.js";
import type { Music } from "../../audio/music.js";
import { projectDir } from "../../paths.js";
import { parseBoard, resolveBoard, type BoardFile, type ResolvedBoard } from "../../spec/board.js";
import { campaignSchema } from "../../spec/campaign.js";
import { parseStoryboard, type Aspect, type Storyboard } from "../../spec/storyboard.js";
import type { Finding } from "../../spec/findings.js";
import { loadCampaign } from "./campaign.js";
import { digest } from "./review.js";

export interface BoardView {
  seconds?: number;
  aspect: Aspect;
  storyboard: Storyboard;
  music?: Music;
  board: ResolvedBoard;
}
export interface Boards {
  file?: BoardFile;
  views: BoardView[];
  layouts?: BoardView[];
  findings: Finding[];
}
type Pair = { seconds: number | null; aspect: Aspect };
function error(message: string): Finding {
  return { source: "schema", rule: "board", severity: "error", message };
}
const stat = (p: string) => lstatSync(p, { throwIfNoEntry: false });
export function artFile(dir: string, file: string) {
  const root = join(dir, "board"),
    art = join(root, "art"),
    path = join(art, file);
  if (!stat(root)?.isDirectory() || !stat(art)?.isDirectory() || !stat(path)?.isFile()) return;
  return path;
}

export function boardView(slug: string, data: Boards, storyboard: Storyboard, music?: Music): BoardView {
  const dir = projectDir(slug),
    { aspect, campaign } = storyboard.format,
    seconds = campaign?.seconds;
  const board = resolveBoard(storyboard, data.file, {
    master: data.views[0]?.aspect ?? aspect,
    art: (file) => {
      const f = artFile(dir, file);
      return f && digest(f);
    },
  });
  const pair = { seconds: seconds ?? null, aspect };
  for (const msg of board.issues) {
    let finding = data.findings.find((f) => f.data?.issue === msg && f.data?.seconds === pair.seconds);
    if (!finding) {
      finding = { ...error(msg), data: { issue: msg, seconds: pair.seconds, views: [] } };
      data.findings.push(finding);
    }
    const pairs = finding.data!.views as Pair[];
    if (!pairs.some((p) => p.aspect === aspect)) pairs.push(pair);
    const label = [...(seconds ? [seconds + "s cut"] : []), ...pairs.map((p) => p.aspect)].join(", ");
    finding.message = msg.replace('":', '" (' + label + "):");
  }
  for (const p of board.panels)
    if (p.status === "needs framing") {
      const message = p.id + " (" + (seconds ? seconds + "s " : "") + aspect + "): needs framing";
      if (!data.findings.some((f) => f.message === message))
        data.findings.push({ ...error(message), severity: "info", data: { views: [pair] } });
    }
  return { aspect, seconds, storyboard, music, board };
}

export async function loadBoard(slug: string): Promise<Boards> {
  const dir = projectDir(slug),
    root = join(dir, "board"),
    file = join(root, "board.json");
  const loaded = await loadStoryboard(slug, dir);
  const { findings, music } = loaded;
  let sb = loaded.storyboard;
  const data: Boards = { views: [], findings };
  const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
  if (!sb && findings[0]?.rule === "music") {
    const raw = read(join(dir, "storyboard.json"));
    if (!existsSync(join(dir, raw.music.src))) {
      const parsed = parseStoryboard(raw);
      if (parsed.ok) sb = parsed.value;
    }
  }
  if (!sb) return data;
  try {
    for (const folder of [root, join(root, "art")]) {
      const entry = stat(folder);
      if (entry && !entry.isDirectory()) throw Error(folder + " must be a regular directory, not a link");
    }
    const entry = stat(file);
    if (entry) {
      if (!entry.isFile()) throw Error("board/board.json must be a regular file");
      const parsed = parseBoard(read(file));
      if (parsed.ok) data.file = parsed.value;
      else findings.push(...parsed.issues.map(error));
    }
  } catch (e) {
    findings.push(error("board/board.json: " + (e as Error).message));
  }
  const known = new Map(sb.scenes.map((s) => [s.id, { elements: s.elements, text: s.text }]));
  const cuts: number[] = [];
  data.views.push(boardView(slug, data, sb, music));
  const manifest = join(dir, "campaign.json");
  if (existsSync(manifest)) {
    try {
      const c = campaignSchema.parse(read(manifest));
      for (const s of c.extraScenes) known.set(s.id, s);
      cuts.push(...c.cuts.map((x) => x.seconds));
      const plans = await loadCampaign(slug, dir);
      for (const plan of plans) data.views.push(boardView(slug, data, plan.resolved, plan.music));
    } catch (e) {
      if (stat(root)?.isDirectory() && stat(file)) findings.push(error("campaign.json: " + (e as Error).message));
    }
  }
  if (!data.file) return data;
  const shapes = new Set<Aspect>();
  for (const p of data.file.panels) {
    const fail = (msg: string) => findings.push(error('panel "' + p.id + '": ' + msg));
    if (!known.has(p.scene)) fail("unknown scene " + p.scene);
    for (const layout of Object.keys(p.layouts ?? {})) {
      if (!layout.includes(" ")) {
        if (layout === sb.format.aspect) fail('put these in "frames"');
        else shapes.add(layout as Aspect);
      } else if (!cuts.includes(parseInt(layout))) fail("unknown cut " + layout + "; available cuts: " + (cuts.join(", ") || "none"));
    }
  }
  for (const key of Object.keys(data.file.assets ?? {})) {
    const [scene, id] = key.split(".");
    if (!known.get(scene)?.elements.some((e) => e.id === id)) findings.push(error("unknown asset target " + key));
  }
  for (const [key, name] of Object.entries(data.file.draw ?? {})) {
    const [scene, id] = key.split("."),
      sc = known.get(scene);
    if (!sc || !(sc.elements.some((e) => e.id === id) || Object.hasOwn(sc.text, id))) findings.push(error("unknown drawing target " + key));
    if (!artFile(dir, name)) findings.push(error("missing or linked board/art/" + name));
  }
  data.layouts = [...shapes].map((aspect) => boardView(slug, data, { ...sb, format: { ...sb.format, aspect } }, music));
  return data;
}
