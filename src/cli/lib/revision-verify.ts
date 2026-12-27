import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { isDeepStrictEqual } from "node:util";
import { buildProject } from "../../build/build.js";
import { stateDir } from "../../paths.js";
import { structuralCheck } from "./revision-structure.js";
import { probe } from "./ffmpeg.js";
import { verifyPrivateFile } from "./private-files.js";
import { digest } from "./review.js";
import { inspectDelivery, verifyRanges } from "./revision-media.js";
import { revisionPage } from "./revision-page.js";
import { info, realDirectory, record, regularFile, type Evidence } from "./revision-store.js";
import { assertFilm, reopenRevision } from "./revisions.js";

async function build(id: Evidence, outDir: string) {
  const result = await buildProject(id.slug, { outDir });
  if (!result.ok || !result.timeline || !result.storyboard || result.hash !== id.source)
    throw Error("Cannot reconstruct the reviewed composition for " + id.slug);
  return result;
}

function embed(path: string) {
  if (regularFile(path).size > 128 * 1024 * 1024) throw Error("Use a smaller render for the offline viewer (128 MiB per file).");
  return "data:video/mp4;base64," + readFileSync(path, "base64");
}

export async function verifyRevision(slug: string, candidate: string) {
  const { before, after, plan, head, scope, pin } = await reopenRevision(slug, candidate);
  const { fps, frames, changes, ranges } = plan;
  const [a, b] = await Promise.all([probe(before.path), probe(after.path)]);
  if (a.width !== b.width || a.height !== b.height || [a, b].some(v => v.frames !== frames || v.fps !== fps))
    throw Error("The encodes do not share the planned dimensions and frame clock.");
  const root = join(stateDir(slug), "revisions");
  if (!info(root)) mkdirSync(root, { mode: 0o700 });
  realDirectory(root);
  const scratch = mkdtempSync(join(tmpdir(), "ct-compare-"));
  try {
    const base = await build(before.identity, join(scratch, "before"));
    const edit = await build(after.identity, join(scratch, "after"));
    const media = ranges.filter(r => r.kind === "picture" || r.kind === "audio");
    if (!media.length) {
      inspectDelivery(before.path, plan);
      inspectDelivery(after.path, plan);
    }
    const measured = media.length ? await verifyRanges({
      before: before.path, after: after.path, baseBuild: base.dir, candidateBuild: edit.dir,
      fps, frames, ranges: media,
    }) : { ok: true, checks: [] };
    let next = 0;
    const checks = ranges.map(r => {
      if (r.kind === "timing" || r.kind === "copy") return structuralCheck(r, base, edit);
      const check = measured.checks[next++];
      if (!check || check.scene !== r.scene || check.kind !== r.kind) throw Error("Incomplete media verification.");
      return check;
    });
    const ok = measured.ok && checks.every(c => c.ok);
    const html = revisionPage({
      title: base.storyboard!.title, aspect: scope.aspect, frames, fps, changes, ranges, checks, hasPin: !!pin,
      baseline: embed(before.path), candidate: embed(after.path),
    });
    // Browser work runs outside the project lock. Reopen decisions, planning
    // references and both exact films before publishing any result.
    const current = await reopenRevision(slug, candidate);
    if (head !== current.head || !isDeepStrictEqual(current.after.identity, after.identity))
      throw Error("Evidence changed while comparing films. Verify again.");
    const comparison = randomUUID();
    const dir = join(root, comparison);
    mkdirSync(dir, { mode: 0o700 });
    const page = join(dir, "index.html");
    verifyPrivateFile(page);
    writeFileSync(page, html, { flag: "wx", mode: 0o600 });
    const hash = digest(page);
    record(slug, head, { kind: "verify", candidate, film: after.identity, ok, comparison, digest: hash }, () => {
      assertFilm(before.identity);
      assertFilm(after.identity);
    });
    return { ok, ...scope, pin, page, before: before.identity, after: after.identity, fps, frames, ranges, changes, checks };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
