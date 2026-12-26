import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { PKG_ROOT, projectDir } from "../paths.js";

const SKIP = new Set([".continuity", "node_modules", ".DS_Store"]);

/**
 * The sorted top-level names under a project (or snapshot) directory that the hash covers:
 * everything but SKIP, `.md` files and directories with no hashed file at any depth (only `.md`,
 * SKIP names or nothing). A directory whose name ends in `.md` counts if it holds a hashed file.
 * Symlinks are listed without looking inside, unless the name ends in `.md`.
 */
export function sourceEntries(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => {
      if (e.name === "board" || SKIP.has(e.name)) return false;
      if (e.isDirectory()) return hashedFiles(join(dir, e.name)).length > 0;
      if (!e.name.endsWith(".md")) return true;
      // a link to a directory is walked like one; throwIfNoEntry keeps a dangling link quiet
      return e.isSymbolicLink() && (statSync(join(dir, e.name), { throwIfNoEntry: false })?.isDirectory() ?? false);
    })
    .map((e) => e.name)
    .sort();
}

function walk(dir: string, out: string[], projectRoot = false) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir).sort()) {
    if ((projectRoot && name === "board") || SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
}

/** The files under `dir` that count towards a project's identity. */
function hashedFiles(dir: string, projectRoot = false): string[] {
  const out: string[] = [];
  walk(dir, out, projectRoot);
  return out.filter((f) => !f.endsWith(".md"));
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
  const ef: string[] = [];
  for (const d of ["src/motion", "src/runtime", "src/kit", "src/themes", "src/build", "src/audio", "src/gl"]) walk(join(PKG_ROOT, d), ef);
  // Hash paths relative to the project dir so a source snapshot hashes like the original.
  const project = hashFiles(hashedFiles(dir, true), dir);
  const engine = hashFiles(ef);
  return { project, engine, combined: createHash("sha256").update(project + engine).digest("hex").slice(0, 12) };
}
