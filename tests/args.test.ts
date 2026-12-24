import { tmpdir } from "node:os";
import { dirname, join, parse } from "node:path";
import { describe, expect, it } from "vitest";
import { assertDisposable } from "../src/build/build.js";
import { COMMANDS } from "../src/cli/commands/index.js";
import { flagNum, flagNums, parseArgs, requireSlug, sceneFlag, UsageError, validateArgs } from "../src/cli/lib/args.js";
import { BUILD_DIR, PROJECTS_DIR, WORK_ROOT, buildDir, projectDir } from "../src/paths.js";

const args = (...argv: string[]) => parseArgs(argv);

describe("requireSlug", () => {
  it("accepts one project folder name, with or without the projects/ prefix", () => {
    const cases: Array<[string, string]> = [
      ["demo", "demo"],
      ["_defects-layout", "_defects-layout"],
      ["projects/demo/", "demo"],
      ["bench-saas-feature-202611040950", "bench-saas-feature-202611040950"],
      ["My_Video.v2", "My_Video.v2"],
    ];
    for (const [given, slug] of cases) expect(requireSlug(args(given)), given).toBe(slug);
  });

  it("rejects anything that is not one folder name", () => {
    for (const bad of ["../x", "a/b", "..", ".", "./demo", ".hidden", "-x", "demo~hook", "demo@3", "x/../../..", "projects/../..", " demo"]) {
      expect(() => requireSlug(args(bad)), bad).toThrow(UsageError);
    }
    expect(() => requireSlug(args())).toThrow(UsageError);
  });
});

describe("validateArgs", () => {
  const cmd = { flags: { draft: "boolean", workers: "number", at: "numbers", scene: "string" }, positionals: 1 } as const;
  const check = (...argv: string[]) => () => validateArgs(parseArgs(argv, cmd.flags), cmd);

  it("accepts each kind of declared flag, and --help", () => {
    expect(check("demo", "--draft", "--workers", "4", "--at=1,2.5", "--scene", "hook")).not.toThrow();
    for (const v of ["true", "false", "1", "0"]) expect(check("demo", `--draft=${v}`), v).not.toThrow();
    expect(check("--help")).not.toThrow();
    expect(check("--h")).not.toThrow();
    // MCP video_review sends an empty list for `at: []`.
    expect(check("demo", "--at=")).not.toThrow();
  });

  it("keeps the project that follows a boolean flag", () => {
    expect(parseArgs(["--draft", "demo"], cmd.flags)).toEqual({ _: ["demo"], flags: { draft: true } });
    expect(parseArgs(["--draft", "demo"])).toEqual({ _: [], flags: { draft: "demo" } });
  });

  it.each([
    [["--drfat"], "unknown flag --drfat (did you mean --draft?)"],
    [["--colour=red"], "unknown flag --colour"],
    [["--constructor"], "unknown flag --constructor"],
    [["--draft=yes"], '--draft takes no value (or true, false, 1, 0), got "yes"'],
    [["--workers"], "--workers needs a value"],
    [["--workers="], "--workers needs a value"],
    [["--scene"], "--scene needs a value"],
    [["--at"], "--at needs a value"],
    [["--workers", "many"], '--workers expects a number, got "many"'],
    [["--at", "1,two"], '--at: "two" is not a number'],
    [["--at", "1,,2"], '--at: "1,,2" has an empty entry'],
    [["extra", "more"], 'unexpected argument "extra"'],
  ])("refuses %j", (argv, message) => {
    const run = check("demo", ...argv);
    expect(run).toThrow(UsageError);
    expect(run).toThrow(message);
  });

  it("reports a bad number as a usage error from the readers too", () => {
    expect(() => flagNum(args("--at=x"), "at")).toThrow(UsageError);
    expect(() => flagNums(args("--at=x"), "at")).toThrow(UsageError);
  });
});

describe("each command's usage and declared flags", () => {
  // Accepted but left out of the usage line on purpose.
  const unlisted: Record<string, string[]> = {
    // `--claude=false` is the older spelling of --no-claude.
    init: ["claude"],
    // TEMPORARY: `--after` reaches the usage string with plan 014's revision; remove at that merge.
    "gate-status": ["after"],
  };

  it.each(COMMANDS.map((c) => [c.name, c] as const))("agree for ct %s", (name, cmd) => {
    const shown = new Set([...cmd.usage.matchAll(/--([a-z][a-z-]*)/g)].map((m) => m[1]));
    const declared = Object.keys(cmd.flags).filter((f) => !unlisted[name]?.includes(f));
    expect([...shown].sort()).toEqual(declared.sort());
  });
});

describe("sceneFlag", () => {
  it("returns the scene id, or undefined when the flag is absent", () => {
    expect(sceneFlag(args("demo", "--scene", "hook"))).toBe("hook");
    expect(sceneFlag(args("demo", "--scene=end-card"))).toBe("end-card");
    expect(sceneFlag(args("demo"))).toBeUndefined();
  });

  it("rejects a value that is not a scene id, and a flag with no value", () => {
    for (const bad of ["x/../..", "../..", "Hook", "a b", "-x", ""]) {
      expect(() => sceneFlag(args("demo", `--scene=${bad}`)), bad).toThrow(UsageError);
    }
    expect(() => sceneFlag(args("demo", "--scene"))).toThrow(UsageError);
  });
});

describe("assertDisposable (the build's delete guard)", () => {
  const src = projectDir("demo");

  it("accepts the build dirs the CLI uses, and a temp dir", () => {
    for (const dir of [buildDir("demo"), buildDir("demo~hook"), join(BUILD_DIR, "demo@3"), join(tmpdir(), "ct-golden-x")]) {
      expect(() => assertDisposable(dir, src), dir).not.toThrow();
    }
  });

  it("refuses the repo, its parents, the projects dir, the build dir and the project's sources", () => {
    for (const dir of [WORK_ROOT, dirname(WORK_ROOT), parse(WORK_ROOT).root, PROJECTS_DIR, BUILD_DIR, src, join(src, "scenes")]) {
      expect(() => assertDisposable(dir, src), dir).toThrow(/refusing to build into/);
    }
  });
});
