import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative } from "node:path";
import { BUILD_DIR, CONFIG_FILE, OUT_DIR, PKG_ROOT, PROJECTS_DIR, WORK_CONFIG, WORK_ROOT, depDir, rel } from "../../paths.js";
import { UsageError } from "../lib/args.js";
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

/** Replace the managed block in `file` (or append it) — re-running init refreshes it, never duplicates it. */
function upsertBlock(file: string, block: string, wrap: (s: string) => string): "created" | "updated" | "unchanged" {
  const managed = wrap(block.trim());
  if (!existsSync(file)) {
    writeFileSync(file, managed + "\n");
    return "created";
  }
  const cur = readFileSync(file, "utf8");
  const begin = cur.indexOf(wrap("").split("\n")[0]);
  let next: string;
  if (begin >= 0) {
    const endMarker = wrap("").split("\n").at(-1)!;
    const end = cur.indexOf(endMarker, begin);
    // Without its end marker the block has no known extent: replacing it would drop whatever follows.
    if (end < 0) throw new UsageError(`${rel(file)} has "${wrap("").split("\n")[0]}" without "${endMarker}": restore that line (or delete the block) and run ct init again`);
    next = cur.slice(0, begin) + managed + cur.slice(end + endMarker.length);
  } else next = cur.replace(/\n*$/, "\n\n") + managed + "\n";
  if (next === cur) return "unchanged";
  writeFileSync(file, next);
  return "updated";
}

/**
 * The managed .gitignore rules. They name each folder by its resolved path from the repo root:
 * git never matches a pattern written with `./`, `..` or a doubled slash. A folder no rule can
 * name gets a warning in place of its rules.
 */
function ignoreRules(): { rules: string; warnings: string[] } {
  const folders = [
    { slot: "{{projects}}", key: "projectsDir", dir: PROJECTS_DIR, exposed: "the private review notes in <project>/.continuity/" },
    { slot: "{{build}}", key: "buildDir", dir: BUILD_DIR, exposed: "generated builds" },
    { slot: "{{out}}", key: "outDir", dir: OUT_DIR, exposed: "renders" },
  ] as const;
  const warnings: string[] = [];
  let lines = template("gitignore").split("\n");
  for (const { slot, key, dir, exposed } of folders) {
    const path = rel(dir);
    const outside = isAbsolute(path);
    // Projects at the root still have rules of their own (/*/.continuity/*); a build or out folder there would be the whole repo.
    if (outside || (path === "." && key !== "projectsDir")) {
      const where = outside ? `outside ${WORK_ROOT}` : "the repo root";
      warnings.push(`${key} "${WORK_CONFIG[key]}" is ${where}, so this repo's .gitignore cannot cover it: git will not ignore ${exposed} there. Point ${key} in ${CONFIG_FILE} at a folder inside the repo, or ignore them yourself`);
      lines = lines.filter((l) => !l.includes(slot));
    } else lines = lines.map((l) => l.replaceAll(slot, path === "." ? "" : posix(path)));
  }
  return { rules: lines.join("\n"), warnings };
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
  async run(a) {
    const changes: string[] = [];
    const done = (what: string) => {
      changes.push(what);
      ok(what);
    };
    const skipClaude = a.flags["no-claude"] === true || a.flags.claude === "false";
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

    const { rules, warnings } = ignoreRules();
    const gi = upsertBlock(join(WORK_ROOT, ".gitignore"), rules, (s) => `# continuity:begin\n${s}\n# continuity:end`);
    if (gi !== "unchanged") done(`${gi} .gitignore`);
    warnings.forEach(warn);

    if (!skipClaude) {
      const md = upsertBlock(join(WORK_ROOT, "CLAUDE.md"), template("CLAUDE.md"), (s) => `${BEGIN}\n${s}\n${END}`);
      if (md !== "unchanged") done(`${md} CLAUDE.md (Continuity rules for agents)`);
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
    emitResult({ root: WORK_ROOT, projectsDir: PROJECTS_DIR, changes, warnings });
    // Toolchain gaps (no Chrome yet, no ffmpeg) don't fail setup; doctor says what to install.
    if ((await doctor.run(a)) !== 0) log("Fix the issues above before checking or rendering (`npx ct doctor` re-checks).");
    return 0;
  },
};
