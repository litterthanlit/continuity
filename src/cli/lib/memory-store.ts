/** Private owner data. Never consult a project file to select a store or assign its brand. */
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { decode, ownerHome, ownerProjectKey, privateBytes, updateOwnerFile } from "./owner-store.js";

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

/** Call under the memory lock only when a proposal or confirmed link needs a durable key. */
export function ensureMemoryProject(slug: string): void {
  ownerProjectKey(slug, "memory", true);
}

/** Lookup never initializes a project or writes a brand association. */
export function memoryProjectKey(slug: string): string {
  return ownerProjectKey(slug, "memory");
}

export function memoryHome(): string {
  return ownerHome(process.env.CT_MEMORY_HOME ?? join(homedir(), ".continuity", "creative-memory"), "CT_MEMORY_HOME");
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

export function updateMemory<T>(fn: (db: MemoryDB) => T): T {
  return updateOwnerFile(memoryHome(), "memory", load, validate, fn);
}
