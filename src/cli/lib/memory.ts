import { createHash } from "node:crypto";
import { lstatSync } from "node:fs";
import { join } from "node:path";
import { stateDir } from "../../paths.js";
import { UsageError } from "./args.js";
import { readDecisions, type Decision } from "./decisions.js";
import { ensureMemoryProject, memoryProjectKey, readMemory, updateMemory, type MemoryDB, type Preference, type Proposal, type Scope } from "./memory-store.js";
import { verifyPrivateFile } from "./private-files.js";

const token = /^[a-z0-9][a-z0-9-]{0,62}$/;
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const normalize = (s: string) => s.normalize("NFKC").toLowerCase().trim().replace(/\s+/gu, " ");

export function parseMemoryTags(value?: string) {
  if (value === undefined) return [];
  const tags = value.split(",").map(t => t.trim());
  if (tags.length > 5 || !tags.every(t => token.test(t)) || new Set(tags).size !== tags.length)
    throw new UsageError("Choose up to five distinct lowercase tags, separated by commas. Use letters, digits and hyphens.");
  return tags.sort();
}

function projectKey(slug: string) {
  if (process.env.CT_MEMORY === "off") throw new UsageError("Memory is disabled by CT_MEMORY=off.");
  return memoryProjectKey(slug);
}

/** Private source words are for the interactive review, never the reusable record. */
function evidence(slug: string) {
  const dir = stateDir(slug);
  if (!lstatSync(dir, { throwIfNoEntry: false })) return [];
  if (!lstatSync(dir).isDirectory()) throw Error("Expected a private project directory.");
  for (const name of ["state.json", "decisions.jsonl"]) {
    const file = join(dir, name);
    const st = lstatSync(file, { throwIfNoEntry: false });
    if (!st) continue;
    if (!st.isFile() || st.nlink !== 1) throw Error("Decision evidence must use regular files without links.");
    verifyPrivateFile(file);
  }
  let history: ReturnType<typeof readDecisions>;
  try {
    history = readDecisions(slug);
  } catch {
    throw Error("Cannot read the project decision history.");
  }
  const { decisions, damaged } = history;
  if (damaged.length || new Set(decisions.map(d => d.id)).size !== decisions.length)
    throw Error("Repair unreadable or duplicate decisions before using them as evidence.");
  return decisions.filter(d => /^d[1-9]\d*$/.test(d.id) && d.by === "owner" && !!d.words?.trim() &&
    (d.kind === "feedback" || d.outcome !== "later"));
}

export function evidenceList(slug: string) {
  projectKey(slug);
  return evidence(slug).slice(-3).reverse().map(({ id, kind }) => ({ id, kind }));
}

function decision(slug: string, id: string) {
  const found = evidence(slug).find(d => d.id === id);
  if (!found) throw new UsageError("Choose a recorded owner decision with words. Deferred choices and agent decisions are ineligible.");
  return found;
}

function relevant(scope: Scope, brand?: string) {
  return scope.kind === "personal" || scope.id === brand;
}

function sameScope(a: Scope, b: Scope) {
  return a.kind === "personal" ? b.kind === "personal" : b.kind === "brand" && a.id === b.id;
}

export type Wording = Pick<Proposal, "scope" | "statement" | "tags" | "exception">;
type Draft = Omit<Preference, "id" | "approvedAt">;

// Stable across key order changes. Any edit to the reviewed content requires a fresh decision.
function identifier(p: Draft) {
  return "p-" + hash([p.project, p.scope.kind, p.scope.kind === "brand" ? p.scope.id : null, p.statement,
    p.tags, p.exception ?? null, p.evidenceId, p.evidenceHash, p.createdAt]).slice(0, 32);
}

function checkRecord(p: Proposal | Preference) {
  if (identifier(p) !== p.id) throw Error("The memory record was edited. Restore it or submit a new proposal.");
}

function noDuplicate(db: MemoryDB, p: Wording, project: string) {
  const candidates = [...db.preferences, ...db.proposals.filter(q => q.project === project)];
  if (candidates.some(q => sameScope(q.scope, p.scope) && normalize(q.statement) === normalize(p.statement)))
    throw Error("This statement is already pending or approved in that scope.");
}

function visible(db: MemoryDB, key: string, tags?: string[]) {
  const items = db.preferences.filter(p => relevant(p.scope, db.brands[key]) && (!tags || p.tags.every(t => tags.includes(t))));
  for (const p of items) checkRecord(p);
  return items.sort((a, b) => Number(b.scope.kind === "brand") - Number(a.scope.kind === "brand") ||
    b.tags.length - a.tags.length || b.approvedAt.localeCompare(a.approvedAt) || a.id.localeCompare(b.id));
}

function forDirector(p: Proposal | Preference) {
  const { id, scope, statement, tags, exception } = p;
  return { id, scope: scope.kind, statement, tags, ...(exception ? { exception } : {}) };
}

/** Explicit planning input only. No project names, examples, prior picks or raw evidence. */
export function recallMemory(slug: string, tags: string[]) {
  if (process.env.CT_MEMORY === "off" || (process.env.CT_MCP === "1" && process.env.CT_MEMORY_MCP !== "1")) return [];
  const key = projectKey(slug);
  return visible(readMemory(), key, tags).slice(0, 3).map(forDirector);
}

export function inspectMemory(slug: string, tags?: string[]) {
  const key = projectKey(slug);
  const db = readMemory();
  return {
    brand: db.brands[key] ?? null,
    active: visible(db, key, tags).map(forDirector),
    pending: db.proposals.filter(p => p.project === key && relevant(p.scope, db.brands[key]))
      .map(p => ({ ...forDirector(p), from: p.evidenceId })),
  };
}

function checkWording(p: Wording, source?: Decision) {
  for (const [s, max] of [[p.statement, 240], [p.exception, 160]] as const) {
    if (s === undefined) continue;
    if (!s.trim() || s.trim() !== s || s.length > max || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(s))
      throw new UsageError("Use a single plain line of up to " + max + " characters, without surrounding whitespace.");
    if (source?.words) {
      const original = normalize(source.words);
      if (normalize(s) === original || (original.length >= 12 && normalize(s).includes(original)))
        throw new UsageError("Write a separate, anonymized lesson. Leave the original quote in the project.");
    }
  }
}

export function proposeMemory(slug: string, from: string, kind: string, statement: string, tags: string[], exception?: string) {
  const before = projectKey(slug);
  if (kind !== "brand" && kind !== "personal") throw new UsageError("Choose --scope personal or brand.");
  return updateMemory(db => {
    if (before !== projectKey(slug)) throw Error("The project changed. Start again.");
    const brand = db.brands[before];
    if (kind === "brand" && !brand) throw new UsageError("Link the project to a brand before proposing brand preferences.");
    const source = decision(slug, from);
    const wording: Wording = { scope: kind === "brand" ? { kind, id: brand } : { kind }, statement, tags, exception };
    checkWording(wording, source);
    noDuplicate(db, wording, before);
    if (db.proposals.filter(p => p.project === before).length >= 3)
      throw new UsageError("Review or dismiss a pending proposal first. Each project can have three.");
    ensureMemoryProject(slug);
    const draft: Omit<Proposal, "id"> = {
      ...wording, project: projectKey(slug), evidenceId: source.id, evidenceHash: hash(source), createdAt: new Date().toISOString(),
    };
    const p = { ...draft, id: identifier(draft) };
    db.proposals.push(p);
    return p.id;
  });
}

export type Action =
  | { kind: "link"; brand: string }
  | { kind: "unlink" }
  | { kind: "approve" | "dismiss" | "revoke" | "export"; id: string }
  | { kind: "import"; wording: Wording };

export function portable(p: Wording) {
  return { version: 1, scope: p.scope, statement: p.statement, tags: p.tags, ...(p.exception ? { exception: p.exception } : {}) };
}

type Preview = {
  key: string;
  brand?: string;
  action: Action;
  label?: string;
  wording?: ReturnType<typeof portable>;
  source?: Decision;
};

/** Prepare an exact operation again inside the lock after confirmation. Never hold a lock while asking. */
function prepare(slug: string, action: Action, db: MemoryDB): Preview {
  const key = projectKey(slug);
  const brand = db.brands[key];
  const context = { key, brand, action };
  if (action.kind === "link" || action.kind === "unlink") {
    if (action.kind === "link") {
      if (!token.test(action.brand)) throw new UsageError("Use a short lowercase brand ID with letters, digits and hyphens.");
      if (brand) throw new UsageError("This project is already linked. Unlink it before choosing another brand.");
    } else {
      if (!brand) throw new UsageError("This project has no linked brand.");
      if (db.proposals.some(p => p.project === key && p.scope.kind === "brand"))
        throw new UsageError("Review or dismiss pending brand proposals before unlinking.");
    }
    return { ...context, label: action.kind === "link" ? action.brand : brand };
  }
  if (action.kind === "import") {
    const p = action.wording;
    if (!relevant(p.scope, brand)) throw new UsageError("Link the project to the same brand before importing.");
    checkWording(p);
    noDuplicate(db, p, key);
    return { ...context, wording: portable(p) };
  }
  if (action.kind === "approve" || action.kind === "dismiss") {
    const p = db.proposals.find(q => q.id === action.id && q.project === key && relevant(q.scope, brand));
    if (!p) throw new UsageError("No matching proposal in this project.");
    if (action.kind === "dismiss") return { ...context, wording: portable(p) };
    checkRecord(p);
    const source = decision(slug, p.evidenceId);
    if (hash(source) !== p.evidenceHash) throw Error("The source decision changed. Dismiss this proposal and review it again.");
    checkWording(p, source);
    noDuplicate({ ...db, proposals: [] }, p, key);
    return { ...context, wording: portable(p), source };
  }
  const p = db.preferences.find(q => q.id === action.id && relevant(q.scope, brand));
  if (!p) throw new UsageError("No matching active preference.");
  if (action.kind === "export") checkRecord(p);
  return { ...context, wording: portable(p) };
}

export const previewChange = (slug: string, action: Action) => prepare(slug, action, readMemory());

export function applyChange(slug: string, action: Action, preview: Preview) {
  return updateMemory(db => {
    const current = prepare(slug, action, db);
    if (hash(preview) !== hash(current)) throw Error("The selection changed during review. Start again.");
    const { key } = current;
    switch (action.kind) {
      case "link":
        ensureMemoryProject(slug);
        db.brands[projectKey(slug)] = action.brand;
        break;
      case "unlink": delete db.brands[key]; break;
      case "dismiss": db.proposals = db.proposals.filter(p => p.id !== action.id); break;
      case "revoke": db.preferences = db.preferences.filter(p => p.id !== action.id); break;
      case "approve": {
        const p = db.proposals.find(p => p.id === action.id)!;
        db.proposals = db.proposals.filter(q => q.id !== action.id);
        db.preferences.push({ ...p, approvedAt: new Date().toISOString() });
        return p.id;
      }
      case "import": {
        const createdAt = new Date().toISOString();
        const draft: Draft = { ...action.wording, project: key, createdAt, evidenceId: "import", evidenceHash: hash(portable(action.wording)) };
        const id = identifier(draft);
        db.preferences.push({ ...draft, id, approvedAt: createdAt });
        return id;
      }
      case "export": throw Error("Export is read-only.");
    }
  });
}
