import { nearest } from "../../spec/nearest.js";
import type { Command } from "./command.js";

export interface Args {
  _: string[];
  flags: Record<string, string | boolean>;
}

export class UsageError extends Error {}

/**
 * `ct cmd a b --flag value --bool --k=v` → { _: [a, b], flags: { flag: "value", bool: true, k: "v" } }.
 * A flag declared boolean in `flags` never takes the next token: `--deep my-video` keeps the project.
 */
export function parseArgs(argv: string[], flags?: Command["flags"]): Args {
  const out: Args = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const body = a.slice(2);
      const eq = body.indexOf("=");
      if (eq >= 0) out.flags[body.slice(0, eq)] = body.slice(eq + 1);
      else if (flags?.[body] !== "boolean" && i + 1 < argv.length && !argv[i + 1].startsWith("--")) out.flags[body] = argv[++i];
      else out.flags[body] = true;
    } else out._.push(a);
  }
  return out;
}

export function flagStr(a: Args, name: string): string | undefined {
  const v = a.flags[name];
  return typeof v === "string" ? v : undefined;
}

export function flagNum(a: Args, name: string): number | undefined {
  const v = flagStr(a, name);
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new UsageError(`--${name} expects a number, got "${v}"`);
  return n;
}

export function flagBool(a: Args, name: string): boolean {
  const v = a.flags[name];
  return v === true || v === "true" || v === "1";
}

/** Comma-separated list of numbers (`--at 1.2,3,4.5`). */
export function flagNums(a: Args, name: string): number[] | undefined {
  const v = flagStr(a, name);
  if (!v) return undefined;
  return v.split(",").map((s) => {
    const n = Number(s.trim());
    if (!Number.isFinite(n)) throw new UsageError(`--${name}: "${s}" is not a number`);
    return n;
  });
}

const BOOLEAN_VALUES: ReadonlyArray<string | boolean> = [true, "true", "false", "1", "0"];

/** Refuse input the command would ignore or misread: an unknown flag, a missing or malformed value, a spare argument. */
export function validateArgs(args: Args, cmd: Pick<Command, "flags" | "positionals">): void {
  for (const [name, value] of Object.entries(args.flags)) {
    if (name === "help" || name === "h") continue;
    if (!Object.hasOwn(cmd.flags, name)) {
      const meant = nearest(name, Object.keys(cmd.flags));
      throw new UsageError(`unknown flag --${name}${meant ? ` (did you mean --${meant}?)` : ""}`);
    }
    const kind = cmd.flags[name];
    if (kind === "boolean") {
      if (!BOOLEAN_VALUES.includes(value)) throw new UsageError(`--${name} takes no value (or true, false, 1, 0), got "${value}"`);
      continue;
    }
    if (typeof value !== "string" || (kind === "number" && !value.trim())) throw new UsageError(`--${name} needs a value`);
    if (kind === "number") flagNum(args, name);
    // An empty list is how a caller with no times to give writes it (MCP `video_review` with `at: []`).
    if (kind === "numbers" && value) {
      if (value.split(",").some((s) => !s.trim())) throw new UsageError(`--${name}: "${value}" has an empty entry`);
      flagNums(args, name);
    }
  }
  const extra = args._[cmd.positionals];
  if (extra !== undefined) throw new UsageError(`unexpected argument "${extra}"`);
}

/** A project is one folder name: it is joined onto the projects, build and state dirs, and the build dir is deleted and rewritten. */
const PROJECT_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;
/** A scene id as the storyboard allows it. */
const SCENE_ID = /^[a-z0-9][a-z0-9-]*$/;

export function requireSlug(a: Args): string {
  const given = a._[0];
  if (!given) throw new UsageError("missing <project> argument");
  const slug = given.replace(/^projects\//, "").replace(/\/$/, "");
  if (!PROJECT_NAME.test(slug)) throw new UsageError(`"${given}" is not a project name (one folder under the projects dir: letters, digits, "-", "_" and ".")`);
  return slug;
}

/** `--scene <id>`: undefined when absent; a usage error when it has no value or is not a scene id. */
export function sceneFlag(a: Args): string | undefined {
  const v = a.flags.scene;
  if (v === undefined) return undefined;
  if (typeof v !== "string" || !SCENE_ID.test(v)) throw new UsageError(`--scene needs a scene id from the storyboard (lowercase letters, digits and "-")`);
  return v;
}
