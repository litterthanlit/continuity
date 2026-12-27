import { createHash } from "node:crypto";
import { createReadStream, lstatSync } from "node:fs";
import { join } from "node:path";
import { projectDir } from "../../paths.js";
import { ASPECTS } from "../../spec/storyboard.js";
import { flagBool, requireSlug } from "../lib/args.js";
import { loadBoard, type Boards } from "../lib/board.js";
import type { Command } from "../lib/command.js";
import { log } from "../lib/log.js";
import { emitResult } from "../lib/result.js";

// Paths have already passed the board schema. Never follow a link, import
// project code, or try to retrieve a credit URL. Stream large plates once.
async function inspect(dir: string, file: string) {
  let path = dir;
  try {
    for (const part of file.split("/")) {
      if (!lstatSync(path).isDirectory()) return { issue: "unsafe path" };
      path = join(path, part);
    }
    const stat = lstatSync(path);
    if (!stat.isFile()) return { issue: "unsafe file" };
    if (!stat.size) return { issue: "empty file" };
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    return { actualSha256: hash.digest("hex"), bytes: stat.size };
  } catch {
    return { issue: "missing or unreadable file" };
  }
}

function placements(views: Boards["views"], target: string) {
  const [scene, id] = target.split(".");
  return views.flatMap(({ aspect, seconds, board }) =>
    board.panels.filter((panel) => panel.scene === scene).flatMap((panel) => {
      const poses = panel.poses.filter((pose) => Object.hasOwn(pose.items, id));
      if (!poses.length) return [];
      const { width, height } = ASPECTS[aspect];
      const w = Math.max(...poses.map((p) => p.items[id].box[2] * width / 100));
      const h = Math.max(...poses.map((p) => p.items[id].box[3] * height / 100));
      const pixels = (scale: number) => ({ width: Math.ceil(w * scale), height: Math.ceil(h * scale) });
      return [{
        panel: panel.id, aspect, seconds: seconds ?? null, frames: poses.map((p) => p.frame),
        native: pixels(1), uhd: aspect === "16:9" || aspect === "9:16" ? pixels(2) : undefined,
      }];
    }),
  );
}

export async function inspectAssets(slug: string) {
  const { file, views, layouts = [], findings } = await loadBoard(slug);
  const work = file?.assets;
  const targets = new Set(Object.keys(work ?? {}));
  for (const { storyboard } of views) for (const scene of storyboard.scenes)
    for (const e of scene.elements) if (e.role === "media") targets.add(scene.id + "." + e.id);
  const media = new Map<string, Awaited<ReturnType<typeof inspect>>>();
  const items = [];
  for (const target of targets) {
    const spec = work?.[target];
    const needs: string[] = [];
    if (!spec) needs.push("brief");
    if (!spec?.source) needs.push("source");
    if (!spec?.rights) needs.push("rights note");
    const path = spec?.file;
    if (path && !media.has(path)) media.set(path, await inspect(projectDir(slug), path));
    const local = path ? media.get(path) : undefined;
    if (!path) needs.push("file");
    if (local?.issue) needs.push(local.issue);
    if (!spec?.sha256) needs.push("pin");
    else if (local?.actualSha256 && local.actualSha256 !== spec.sha256) needs.push("file changed");
    items.push({ target, ...spec, bytes: local?.bytes, actualSha256: local?.actualSha256, placements: placements([...views, ...layouts], target), needs });
  }
  const valid = views.length > 0 && !findings.some((f) => f.severity === "error");
  return { valid, ready: valid && !!items.length && items.every((i) => !i.needs.length), items, findings };
}

export const assets: Command = {
  name: "assets",
  summary: "List shot briefs, drawn sizes, credits and local file changes before production.",
  usage: "ct assets <project> [--require] [--json]",
  flags: { require: "boolean", json: "boolean" },
  positionals: 1,
  async run(a) {
    const data = await inspectAssets(requireSlug(a));
    const ok = flagBool(a, "require") ? data.ready : data.valid;
    const result = { ...data, ok };
    emitResult(result);
    if (flagBool(a, "json")) log(JSON.stringify(result, null, 2));
    else {
      for (const f of data.findings) log(f.severity + " · " + f.message);
      if (!data.items.length) log("No assets planned. Add assets to board/board.json.");
      for (const item of data.items) {
        log([item.target, item.kind, item.brief].filter(Boolean).join(" · "));
        for (const { panel, aspect, seconds, native, uhd } of item.placements) {
          const label = (seconds ? seconds + "s " : "") + aspect;
          log("  " + panel + " · " + label + " · " + native.width + "×" + native.height + (uhd ? " · 4K " + uhd.width + "×" + uhd.height : ""));
        }
        if (item.file) log("  " + item.file + " · " + (item.actualSha256 ?? "unavailable"));
        if (item.source || item.rights) log("  " + [item.source, item.rights].filter(Boolean).join(" · "));
        log(item.needs.length ? "  Needs attention · " + item.needs.join(", ") : "  Pinned");
      }
      log("Sizes cover drawn poses. Verify camera crops, rights and final usage separately.");
    }
    return ok ? 0 : 1;
  },
};
