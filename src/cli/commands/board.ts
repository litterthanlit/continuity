import { join } from "node:path";
import { stateDir } from "../../paths.js";
import { formatFindings } from "../../spec/findings.js";
import { flagNum, flagStr, requireSlug, UsageError } from "../lib/args.js";
import { pastBoard, prepareBoard } from "../lib/board-artifact.js";
import type { Command } from "../lib/command.js";
import { log } from "../lib/log.js";
import { emitResult } from "../lib/result.js";

export const board: Command = {
  name: "board",
  summary: "Draw an offline storyboard and sheet before building scenes.",
  usage: "ct board <project> [--cut 15] [--aspect 9:16] | --snapshot <digest>",
  flags: { cut: "number", aspect: "string", snapshot: "string" },
  positionals: 1,
  async run(a) {
    const slug = requireSlug(a),
      cut = flagNum(a, "cut"),
      aspect = flagStr(a, "aspect");
    const target = flagStr(a, "snapshot");
    if (target !== undefined) {
      if (cut !== undefined || aspect !== undefined) throw new UsageError("--snapshot identifies the cut and aspect already");
      const saved = pastBoard(slug, target);
      const dir = join(stateDir(slug), "boards", saved.id);
      show(saved, dir);
      log("Archived sources " + join(dir, "source"));
      return 0;
    }
    const { artifact, snapshot, findings } = await prepareBoard(slug, cut, aspect);
    if (findings.length) log(formatFindings(findings));
    if (!artifact || !snapshot) {
      emitResult({ findings, ok: false });
      return 1;
    }
    show(snapshot, artifact.dir);
    return snapshot.ok ? 0 : 1;
  },
};

function show(snapshot: ReturnType<typeof pastBoard>, dir: string) {
  const page = join(dir, snapshot.page),
    image = join(dir, snapshot.image);
  emitResult({ ...snapshot, dir, page, image, panels: snapshot.panels.map((p) => ({ ...p, images: p.images.map((f) => join(dir, f)) })) });
  for (const p of snapshot.panels) log(p.id + " · " + p.status + " · " + p.picture + " · frames " + p.from + "–" + p.to);
  log(page);
  log(image);
  log("Board " + snapshot.digest);
}
