/** Private owner data. Never consult a project file to select a store or assign its brand. */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync,
  renameSync, rmdirSync, unlinkSync, writeFileSync, type Stats,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { z } from "zod";
import { PKG_ROOT, PROJECTS_DIR, WORK_CONFIG, WORK_ROOT, projectDir } from "../../paths.js";
import { verifyPrivateFile } from "./private-files.js";

const hash = z.string().regex(/^[0-9a-f]{64}$/);
const slug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/);
const line = (limit: number) => z.string().min(1).max(limit).refine(
  s => s.trim() === s && !/[\p{Cc}\p{Cs}\p{Cf}\p{Zl}\p{Zp}]/u.test(s),
);
const scope = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("personal") }),
  z.strictObject({ kind: z.literal("brand"), id: slug }),
]);
const proposal = z.strictObject({
  id: z.string().regex(/^p-[0-9a-f]{32}$/),
  project: hash,
  scope,
  statement: line(240),
  tags: z.array(slug).max(5).refine(tags => new Set(tags).size === tags.length),
  exception: line(160).optional(),
  evidenceId: z.string().regex(/^d[1-9][0-9]*$/),
  evidenceHash: hash,
  createdAt: z.iso.datetime(),
});
const preference = proposal.extend({
  evidenceId: z.union([proposal.shape.evidenceId, z.literal("import")]),
  approvedAt: z.iso.datetime(),
});
const database = z.strictObject({
  version: z.literal(1),
  brands: z.record(hash, slug),
  proposals: z.array(proposal),
  preferences: z.array(preference),
});

export type Scope = z.infer<typeof scope>;
export type Proposal = z.infer<typeof proposal>;
export type Preference = z.infer<typeof preference>;
export type MemoryDB = z.infer<typeof database>;

/** Project names are local. A project may not follow a link or redirect its root into another workspace. */
function checkedProject(slug: string) {
  const configured = WORK_CONFIG.projectsDir;
  if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(slug) || isAbsolute(configured) || configured.split(/[\\/]/).includes(".."))
    throw Error("Creative memory requires a project inside this workspace.");
  if (!lstatSync(WORK_ROOT).isDirectory()) throw Error("Creative memory requires a real workspace directory.");
  const root = realpathSync(WORK_ROOT);
  const path = projectDir(slug);
  for (let p = path; p !== WORK_ROOT; p = dirname(p)) {
    if (dirname(p) === p || !lstatSync(p, { throwIfNoEntry: false })?.isDirectory())
      throw Error("Creative memory requires an existing project with no linked directories.");
  }
  const project = realpathSync(path);
  if (project !== join(root, relative(WORK_ROOT, PROJECTS_DIR), slug))
    throw Error("Creative memory cannot use a redirected project.");
  return { root, project };
}

// Keep only a random ID in the project's ignored state. A fresh checkout or a
// replacement project with the same slug must start without the previous brand.
function projectNonce(project: string, create: boolean) {
  const dir = join(project, ".continuity");
  const state = lstatSync(dir, { throwIfNoEntry: false });
  if (state && !state.isDirectory()) throw Error("Creative memory requires a real .continuity directory.");
  if (!state && create) mkdirSync(dir, { mode: 0o700 });
  const file = join(dir, "memory-project-id");
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (!info && !create) return "UNBOUND";
  verifyPrivateFile(file);
  if (!info) {
    const nonce = randomBytes(16).toString("hex");
    writeFileSync(file, nonce, { flag: "wx", mode: 0o600, flush: true });
    return nonce;
  }
  const nonce = privateBytes(file, 32)?.toString("utf8");
  if (!nonce || !/^[a-f0-9]{32}$/.test(nonce)) throw Error("Invalid private memory-project-id.");
  return nonce;
}

/** Call under the memory lock only when a proposal or confirmed link needs a durable key. */
export function ensureMemoryProject(slug: string): void {
  projectNonce(checkedProject(slug).project, true);
}

/** Lookup never initializes a project or writes a brand association. */
export function memoryProjectKey(slug: string): string {
  const { root, project } = checkedProject(slug);
  const nonce = projectNonce(project, false);
  return createHash("sha256").update(JSON.stringify([root, project, slug, nonce])).digest("hex");
}

function requirePrivate(info: Stats, mode: number) {
  if (process.platform !== "win32" && (info.uid !== process.getuid?.() || (info.mode & 0o777) !== mode))
    throw Error(`Creative memory requires owner-only permissions (${mode.toString(8)}).`);
}

/** Return the checked location without creating a directory or reading the database. */
export function memoryHome(): string {
  const home = process.env.CT_MEMORY_HOME ?? join(homedir(), ".continuity", "creative-memory");
  if (!isAbsolute(home) || home.split(sep).includes("..")) throw Error("CT_MEMORY_HOME must be an absolute path without traversal.");
  const dir = resolve(home);
  const ancestors = [];
  for (let p = dir; ; p = dirname(p)) {
    ancestors.push(p);
    if (dirname(p) === p) break;
  }
  const roots = [realpathSync(WORK_ROOT), realpathSync(PKG_ROOT), PROJECTS_DIR];
  for (const p of ancestors.reverse()) {
    const info = lstatSync(p, { throwIfNoEntry: false });
    if (info && !info.isDirectory()) throw Error("Creative memory needs real directories without links.");
    // Sandboxes may reserve an empty .git directory at the root of a volume.
    const marker = info && lstatSync(join(p, ".git"), { throwIfNoEntry: false });
    if (roots.includes(p) || (marker && (!marker.isDirectory() || lstatSync(join(p, ".git", "HEAD"), { throwIfNoEntry: false }))))
      throw Error("Store creative memory outside workspaces and Git repositories.");
  }
  const info = lstatSync(dir, { throwIfNoEntry: false });
  if (info) requirePrivate(info, 0o700);
  return dir;
}

function validate(raw: unknown) {
  const result = database.safeParse(raw);
  // Never emit Zod diagnostics containing private field values.
  if (!result.success || Object.hasOwn((raw as MemoryDB).brands, "__proto__"))
    throw Error("Invalid creative memory data. Check the version and fields in memory.json.");
  const db = result.data;
  const ids = new Set<string>();
  const pending = new Map<string, number>();
  for (const { id } of [...db.proposals, ...db.preferences]) {
    if (ids.has(id)) throw Error("Duplicate creative memory ID. Repair memory.json before continuing.");
    ids.add(id);
  }
  for (const { project } of db.proposals) {
    const count = (pending.get(project) ?? 0) + 1;
    if (count > 3) throw Error("Review or dismiss a pending proposal first. Each project can have up to three.");
    pending.set(project, count);
  }
  return db;
}

// JSON.parse keeps just the last occurrence of a repeated key. Refuse ambiguous
// mappings even when an escaped spelling of the same key was used in a hand edit.
function decode(bytes: Buffer): unknown {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const raw = JSON.parse(text);
  // In valid JSON each colon outside a string introduces exactly one value.
  const count = (s: string) => s.replace(/"(?:[^"\\]|\\.)*"/g, "").match(/:/g)?.length ?? 0;
  if (count(text) !== count(JSON.stringify(raw))) throw Error("Duplicate JSON key");
  return raw;
}

function privateBytes(file: string, limit = Infinity) {
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (!info) return;
  if (!info.isFile() || info.nlink !== 1) throw Error("Creative memory requires a regular file with no other links.");
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const current = fstatSync(fd);
    if (!current.isFile() || current.nlink !== 1) throw Error("Creative memory cannot read a linked file.");
    requirePrivate(current, 0o600);
    if (current.size > limit) throw Error("Invalid private memory-project-id.");
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

function load(file: string): MemoryDB {
  const bytes = privateBytes(file);
  if (!bytes) return { version: 1, brands: {}, proposals: [], preferences: [] };
  let raw: unknown;
  try {
    raw = decode(bytes);
  } catch {
    throw Error("Unreadable creative memory. Repair memory.json before continuing.");
  }
  return validate(raw);
}

export function readMemory(): MemoryDB {
  return load(join(memoryHome(), "memory.json"));
}

/** Serialize writers across projects. Never break a lock by age while another writer may still own it. */
export function updateMemory<T>(fn: (db: MemoryDB) => T): T {
  const dir = memoryHome();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  requirePrivate(lstatSync(dir), 0o700);
  const lock = join(dir, ".memory.lock");
  const deadline = Date.now() + 10_000;
  const sleeper = new Int32Array(new SharedArrayBuffer(4));
  for (;;) {
    try {
      mkdirSync(lock, { mode: 0o700 });
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      const info = lstatSync(lock, { throwIfNoEntry: false });
      if (info && !info.isDirectory()) throw Error("Invalid creative memory lock.");
      if (Date.now() > deadline) throw Error("Creative memory is busy. Check for an interrupted writer before removing .memory.lock.");
      Atomics.wait(sleeper, 0, 0, 20);
    }
  }
  try {
    const file = join(dir, "memory.json");
    const db = load(file);
    const result = fn(db);
    const data = JSON.stringify(validate(db), null, 2) + "\n";
    const temp = join(dir, `.memory-${randomUUID()}.tmp`);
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
