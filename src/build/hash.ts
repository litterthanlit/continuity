import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { PKG_ROOT, projectDir } from "../paths.js";

const SKIP = new Set([".continuity", "node_modules", ".DS_Store"]);

/**
 * The sorted top-level names under a project (or snapshot) directory that the hash covers:
 * everything but SKIP and `.md` files. A directory whose name ends in `.md` counts.
 */
export function sourceEntries(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => {
      if (SKIP.has(e.name)) return false;
      if (!e.name.endsWith(".md") || e.isDirectory()) return true;
      // a link to a directory is walked like one; throwIfNoEntry keeps a dangling link quiet
      return e.isSymbolicLink() && (statSync(join(dir, e.name), { throwIfNoEntry: false })?.isDirectory() ?? false);
    })
    .map((e) => e.name)
    .sort();
}

function walk(dir: string, out: string[]) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir).sort()) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
}

function hashFiles(files: string[], base = PKG_ROOT): string {
  const h = createHash("sha256");
  for (const f of files) {
    h.update(relative(base, f));
    h.update("\0");
    h.update(readFileSync(f));
    h.update("\0");
  }
  return h.digest("hex").slice(0, 12);
}

/** Identity of everything that affects a project's render: its sources + the engine. */
export function sourceHash(slug: string, dir = projectDir(slug)): { project: string; engine: string; combined: string } {
  const pf: string[] = [];
  walk(dir, pf);
  const ef: string[] = [];
  for (const d of ["src/motion", "src/runtime", "src/kit", "src/themes", "src/build", "src/audio", "src/gl"]) walk(join(PKG_ROOT, d), ef);
  // Hash paths relative to the project dir so a source snapshot hashes like the original.
  const project = hashFiles(pf.filter((f) => !f.endsWith(".md")), dir);
  const engine = hashFiles(ef);
  return { project, engine, combined: createHash("sha256").update(project + engine).digest("hex").slice(0, 12) };
}
