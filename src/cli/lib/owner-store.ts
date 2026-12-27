/** Shared filesystem protections for separate, owner-controlled stores. */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync,
  renameSync, rmdirSync, unlinkSync, writeFileSync, type Stats,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { PKG_ROOT, PROJECTS_DIR, WORK_CONFIG, WORK_ROOT, projectDir } from "../../paths.js";
import { verifyPrivateFile } from "./private-files.js";

/** Project names are local. A project may not follow a link or redirect its root into another workspace. */
function checkedProject(slug: string) {
  const configured = WORK_CONFIG.projectsDir;
  if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(slug) || isAbsolute(configured) || configured.split(/[\\/]/).includes(".."))
    throw Error("Owner storage requires a project inside this workspace.");
  if (!lstatSync(WORK_ROOT).isDirectory()) throw Error("Owner storage requires a real workspace directory.");
  const root = realpathSync(WORK_ROOT);
  const path = projectDir(slug);
  for (let p = path; p !== WORK_ROOT; p = dirname(p)) {
    if (dirname(p) === p || !lstatSync(p, { throwIfNoEntry: false })?.isDirectory())
      throw Error("Owner storage requires an existing project with no linked directories.");
  }
  const project = realpathSync(path);
  if (project !== join(root, relative(WORK_ROOT, PROJECTS_DIR), slug))
    throw Error("Owner storage cannot use a redirected project.");
  return { root, project };
}

// Keep only a random ID in the project's ignored state. A fresh checkout or a
// replacement project with the same slug must start without the previous brand.
function projectNonce(project: string, name: string, create: boolean) {
  const dir = join(project, ".continuity");
  const state = lstatSync(dir, { throwIfNoEntry: false });
  if (state && !state.isDirectory()) throw Error("Owner storage requires a real .continuity directory.");
  if (!state && create) mkdirSync(dir, { mode: 0o700 });
  const file = join(dir, name + "-project-id");
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (!info && !create) return "UNBOUND";
  verifyPrivateFile(file);
  if (!info) {
    const nonce = randomBytes(16).toString("hex");
    writeFileSync(file, nonce, { flag: "wx", mode: 0o600, flush: true });
    return nonce;
  }
  const nonce = privateBytes(file, 32, name + "-project-id")?.toString("utf8");
  if (!nonce || !/^[a-f0-9]{32}$/.test(nonce)) throw Error("Invalid private " + name + "-project-id.");
  return nonce;
}

export function ownerProjectKey(slug: string, name: "memory" | "library", create = false) {
  const { root, project } = checkedProject(slug);
  const nonce = projectNonce(project, name, create);
  return createHash("sha256").update(JSON.stringify([root, project, slug, nonce])).digest("hex");
}

function requirePrivate(info: Stats, mode: number) {
  if (process.platform !== "win32" && (info.uid !== process.getuid?.() || (info.mode & 0o777) !== mode))
    throw Error(`Owner storage requires owner-only permissions (${mode.toString(8)}).`);
}

/** Return the checked location without creating a directory or reading the database. */
export function ownerHome(home: string, setting: string): string {
  if (!isAbsolute(home) || home.split(sep).includes("..")) throw Error(setting + " must be an absolute path without traversal.");
  const dir = resolve(home);
  const ancestors = [];
  for (let p = dir; ; p = dirname(p)) {
    ancestors.push(p);
    if (dirname(p) === p) break;
  }
  const roots = [realpathSync(WORK_ROOT), realpathSync(PKG_ROOT), PROJECTS_DIR];
  for (const p of ancestors.reverse()) {
    const info = lstatSync(p, { throwIfNoEntry: false });
    if (info && !info.isDirectory()) throw Error("Owner storage needs real directories without links.");
    // Sandboxes may reserve an empty .git directory at the root of a volume.
    const marker = info && lstatSync(join(p, ".git"), { throwIfNoEntry: false });
    if (roots.includes(p) || (marker && (!marker.isDirectory() || lstatSync(join(p, ".git", "HEAD"), { throwIfNoEntry: false }))))
      throw Error("Keep owner data outside workspaces and Git repositories.");
  }
  const info = lstatSync(dir, { throwIfNoEntry: false });
  if (info) requirePrivate(info, 0o700);
  return dir;
}

// JSON.parse keeps just the last occurrence of a repeated key. Refuse ambiguous
// mappings even when an escaped spelling of the same key was used in a hand edit.
export function decode(bytes: Buffer): unknown {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const raw = JSON.parse(text);
  // In valid JSON each colon outside a string introduces exactly one value.
  const count = (s: string) => s.replace(/"(?:[^"\\]|\\.)*"/g, "").match(/:/g)?.length ?? 0;
  if (count(text) !== count(JSON.stringify(raw))) throw Error("Duplicate JSON key");
  return raw;
}

export function privateBytes(file: string, limit = Infinity, label = "file") {
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (!info) return;
  if (!info.isFile() || info.nlink !== 1) throw Error("Owner storage requires a regular file with no other links.");
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const current = fstatSync(fd);
    if (!current.isFile() || current.nlink !== 1) throw Error("Owner storage cannot read a linked file.");
    requirePrivate(current, 0o600);
    if (current.size > limit) throw Error("Invalid private " + label + ".");
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** Serialize writers across projects. Never break a lock by age while another writer may still own it. */
export function updateOwnerFile<D, T>(
  dir: string, name: "memory" | "library", load: (file: string) => D,
  validate: (raw: unknown) => D, fn: (db: D) => T,
): T {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  requirePrivate(lstatSync(dir), 0o700);
  const lock = join(dir, "." + name + ".lock");
  const deadline = Date.now() + 10_000;
  const sleeper = new Int32Array(new SharedArrayBuffer(4));
  for (;;) {
    try {
      mkdirSync(lock, { mode: 0o700 });
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      const info = lstatSync(lock, { throwIfNoEntry: false });
      if (info && !info.isDirectory()) throw Error("Invalid owner storage lock.");
      if (Date.now() > deadline) throw Error("Owner storage is busy. Check for an interrupted writer before removing ." + name + ".lock.");
      Atomics.wait(sleeper, 0, 0, 20);
    }
  }
  try {
    const file = join(dir, name + ".json");
    const db = load(file);
    const result = fn(db);
    const data = JSON.stringify(validate(db), null, 2) + "\n";
    const temp = join(dir, `.${name}-${randomUUID()}.tmp`);
    const fd = openSync(temp, "wx", 0o600);
    try {
      try {
        writeFileSync(fd, data, { flush: true });
      } finally {
        closeSync(fd);
      }
      renameSync(temp, file);
    } catch (e) {
      unlinkSync(temp);
      throw e;
    }
    return result;
  } finally {
    rmdirSync(lock);
  }
}
