import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { BUILD_DIR, CONFIG_FILE, OUT_DIR, PKG_ROOT, PROJECTS_DIR, WORK_CONFIG, WORK_ROOT, depDir, rel } from "../../paths.js";
import { flagBool, UsageError } from "../lib/args.js";
import type { Command } from "../lib/command.js";
import { color, log, ok, warn } from "../lib/log.js";
import { emitResult } from "../lib/result.js";
import { doctor } from "./doctor.js";
import { ensureEsmProjects } from "./new.js";

const BEGIN = "<!-- continuity:begin (managed by `npx ct init`) -->";
const END = "<!-- continuity:end -->";
const PERMISSIONS = ["Bash(npx ct:*)", "Bash(ffprobe:*)"];

const template = (name: string) => readFileSync(join(PKG_ROOT, "templates", "init", name), "utf8");
const posix = (p: string) => p.split("\\").join("/");

function writeIfMissing(file: string, content: string): boolean {
  if (existsSync(file)) return false;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  return true;
}

/**
 * Replace the managed block in `file` (or append it); re-running init refreshes it, never duplicates it.
 * A marker counts only as a whole line. With `ours`, a line of the old block that ct never writes is
 * the user's: it moves to just below the block and is returned in `moved`.
 */
function upsertBlock(file: string, block: string, wrap: (s: string) => string, ours?: (line: string) => boolean): { state: "created" | "updated" | "unchanged"; moved: string[] } {
  const managed = wrap(block.trim());
  let moved: string[] = [];
  if (!existsSync(file)) {
    writeFileSync(file, managed + "\n");
    return { state: "created", moved };
  }
  const cur = readFileSync(file, "utf8");
  const [first, , last] = wrap("").split("\n");
  const lines = cur.split("\n");
  const is = (marker: string) => (line: string) => line.replace(/[ \t\r]+$/, "") === marker;
  const begin = lines.findIndex(is(first));
  let next: string;
  if (begin >= 0) {
    const end = lines.findIndex((line, i) => i > begin && is(last)(line));
    // Without its end marker the block has no known extent: replacing it would drop whatever follows.
    if (end < 0) throw new UsageError(`${rel(file)} has "${first}" without "${last}": restore that line (or delete the block) and run ct init again`);
    const written = new Set(managed.split("\n"));
    if (ours) moved = lines.slice(begin + 1, end).filter((l) => l.trim() !== "" && !written.has(l.trimEnd()) && !ours(l.trimEnd()));
    next = [...lines.slice(0, begin), managed + lines[end].slice(last.length), ...moved, ...lines.slice(end + 1)].join("\n");
  } else next = cur.replace(/\n*$/, "\n\n") + managed + "\n";
  if (next === cur) return { state: "unchanged", moved };
  writeFileSync(file, next);
  return { state: "updated", moved };
}

/**
 * A .gitignore rule that some version of ct wrote, whatever its folders were. The projects rules are
 * known by the template's text after any folder. A build or out rule is only "/folder/", so it is
 * claimed only when Git could never have matched it; otherwise it may be the user's and stays.
 */
function ownIgnoreRule(line: string): boolean {
  if (line.startsWith("#")) return false;
  const projects = template("gitignore").split("\n").filter((t) => t.includes("{{projects}}"));
  const known = projects.some((t) => {
    const [mark, tail] = t.split("{{projects}}");
    return line.startsWith("!") === (mark === "!") && line.endsWith(tail);
  });
  const folder = /^\/(.*)\/$/.exec(line)?.[1];
  return known || (folder !== undefined && (/^[A-Za-z]:\//.test(folder) || folder.split("/").some((part) => ["", ".", ".."].includes(part))));
}

/** The path with its links followed; what does not exist yet hangs off its nearest existing parent. */
function realPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return dirname(path) === path ? path : join(realPath(dirname(path)), basename(path));
  }
}

/**
 * Editor support for scene files: `continuity` and preact resolve to the installed
 * package's copies (the same ones `ct` aliases at run time). Lives in the projects
 * dir so it never touches the repo's own tsconfig; re-run init after upgrading.
 */
function projectsTsconfig(): string {
  const from = PROJECTS_DIR;
  const to = (p: string) => posix(relative(from, p));
  const preact = depDir("preact");
  return (
    JSON.stringify(
      {
        compilerOptions: {
          target: "ES2023",
          module: "NodeNext",
          moduleResolution: "NodeNext",
          lib: ["ES2023", "DOM", "DOM.Iterable"],
          jsx: "react-jsx",
          jsxImportSource: "preact",
          strict: true,
          noEmit: true,
          skipLibCheck: true,
          resolveJsonModule: true,
          isolatedModules: true,
          paths: {
            continuity: [to(join(PKG_ROOT, "src", "index.ts"))],
            preact: [to(preact)],
            "preact/*": [to(preact) + "/*"],
          },
        },
        include: ["./**/*"],
        exclude: ["./*/.continuity"],
      },
      null,
      2,
    ) + "\n"
  );
}

/**
 * Git matches only paths written from the folder that holds the .gitignore, so `./videos`,
 * `videos/` and absolute paths are rewritten. A folder outside the repo cannot have a rule.
 */
function ignoreRules(): string {
  let text = template("gitignore");
  for (const [name, dir] of [["projects", PROJECTS_DIR], ["build", BUILD_DIR], ["out", OUT_DIR]]) {
    // Git follows no links inside a repo, so the rules name the real folders.
    const path = relative(realPath(WORK_ROOT), realPath(dir)).split(sep).join("/");
    const outside = path === ".." || path.startsWith("../") || isAbsolute(path);
    if (outside) warn(`no .gitignore rules for ${dir}, which is outside this repo`);
    // The repo itself is a fine projects folder ("/*/.continuity/*"); as build or out it gets no rule.
    const drop = outside || (!path && name !== "projects");
    text = text
      .split("\n")
      .filter((line) => !drop || !line.includes(`{{${name}}}`))
      .join("\n")
      // Git reads \ * ? [ as pattern syntax and a leading # or ! as its own; "$" must reach the file as it is.
      .replaceAll(`{{${name}}}`, () => path.replace(/[\\*?[]|^[#!]| $/g, "\\$&"));
  }
  return text;
}

function mergePermissions(file: string): string[] {
  let settings: { permissions?: { allow?: string[] } } & Record<string, unknown> = {};
  if (existsSync(file)) settings = JSON.parse(readFileSync(file, "utf8"));
  const allow = (settings.permissions ??= {}).allow ?? [];
  const added = PERMISSIONS.filter((p) => !allow.includes(p));
  if (!added.length) return [];
  settings.permissions.allow = [...allow, ...added];
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(settings, null, 2) + "\n");
  return added;
}

export const init: Command = {
  name: "init",
  summary: "Set up this repo for Continuity: config, projects dir, .gitignore, CLAUDE.md rules, Claude Code permissions.",
  usage: "ct init [--no-claude]",
  flags: { "no-claude": "boolean", claude: "boolean" },
  positionals: 0,
  async run(a) {
    const changes: string[] = [];
    const done = (what: string) => {
      changes.push(what);
      ok(what);
    };
    const skipClaude = flagBool(a, "no-claude") || (a.flags.claude !== undefined && !flagBool(a, "claude"));
    log(color.bold(`Continuity → ${WORK_ROOT}`));

    if (writeIfMissing(join(WORK_ROOT, CONFIG_FILE), JSON.stringify(WORK_CONFIG, null, 2) + "\n")) done(`wrote ${CONFIG_FILE}`);
    mkdirSync(PROJECTS_DIR, { recursive: true });
    if (ensureEsmProjects()) done(`wrote ${rel(join(PROJECTS_DIR, "package.json"))} (scene files are ES modules)`);
    const tsconfig = join(PROJECTS_DIR, "tsconfig.json");
    const tsNext = projectsTsconfig();
    if (!existsSync(tsconfig) || readFileSync(tsconfig, "utf8") !== tsNext) {
      writeFileSync(tsconfig, tsNext);
      done(`wrote ${rel(tsconfig)} (editor types for scene files)`);
    }

    const ignore = ignoreRules();
    const gi = upsertBlock(join(WORK_ROOT, ".gitignore"), ignore, (s) => `# continuity:begin\n${s}\n# continuity:end`, ownIgnoreRule);
    if (gi.state !== "unchanged") done(`${gi.state} .gitignore`);
    if (gi.moved.length) warn(`.gitignore: lines ct did not write were moved below the Continuity block:\n  ${gi.moved.join("\n  ")}`);

    if (!skipClaude) {
      const md = upsertBlock(join(WORK_ROOT, "CLAUDE.md"), template("CLAUDE.md"), (s) => `${BEGIN}\n${s}\n${END}`);
      if (md.state !== "unchanged") done(`${md.state} CLAUDE.md (Continuity rules for agents)`);
      const added = mergePermissions(join(WORK_ROOT, ".claude", "settings.json"));
      if (added.length) done(`allowed ${added.join(", ")} in .claude/settings.json`);
    }

    log(`
${color.bold("Next")}
  1. In Claude Code, add the agent layer (skills, director/scene-builder/critic agents, hooks):
       /plugin marketplace add litterthanlit/continuity
       /plugin install continuity@continuity
  2. Make a video:  /continuity:make-video <your brief>
     or by hand:    npx ct new <slug> --aspect 16:9  →  npx ct check <slug>  →  npx ct render <slug>
`);
    emitResult({ root: WORK_ROOT, projectsDir: PROJECTS_DIR, changes });
    // Toolchain gaps (no Chrome yet, no ffmpeg) don't fail setup; doctor says what to install.
    if ((await doctor.run(a)) !== 0) log("Fix the issues above before checking or rendering (`npx ct doctor` re-checks).");
    return 0;
  },
};
