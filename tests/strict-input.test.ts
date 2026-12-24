import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildProject } from "../src/build/build.js";
import { PKG_ROOT } from "../src/paths.js";
import { nearest } from "../src/spec/nearest.js";
import { parseStoryboard } from "../src/spec/storyboard.js";

describe("nearest", () => {
  const flags = ["draft", "scene", "blur", "transition", "every", "per"];

  it("suggests the name one slip away, counting a swap of neighbours as one", () => {
    expect(nearest("drfat", flags)).toBe("draft");
    expect(nearest("sceen", flags)).toBe("scene");
    expect(nearest("blurr", flags)).toBe("blur");
    expect(nearest("Tranzition", flags)).toBe("transition");
  });

  it("suggests nothing when no name is close", () => {
    expect(nearest("colour", flags)).toBeUndefined();
    expect(nearest("x", flags)).toBeUndefined();
    expect(nearest("draft", [])).toBeUndefined();
  });
});

describe("a storyboard key nobody reads", () => {
  const board = () => ({
    title: "Strict",
    format: { aspect: "16:9" },
    music: { src: "assets/music.wav" },
    scenes: [
      { id: "a", duration: 2, intent: "A fixture scene.", transition: { type: "crossfade" }, beats: [{ id: "b1", at: 0.5 }], elements: [{ id: "title" }] },
      { id: "b", duration: 2, intent: "A fixture scene." },
    ],
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each case writes a key the schema does not have
  type Board = Record<string, any>;
  const issues = (edit: (b: Board) => void) => {
    const b: Board = board();
    edit(b);
    const parsed = parseStoryboard(b);
    return parsed.ok ? [] : parsed.issues;
  };

  it("accepts the fixture as it is", () => {
    expect(issues(() => {})).toEqual([]);
  });

  const cases: Array<[string, (b: Board) => void, string]> = [
    ["the top level", (b) => (b.registr = "calm"), '(root): unknown key "registr" (did you mean "register"?)'],
    ["format", (b) => (b.format.fsp = 30), 'format: unknown key "fsp" (did you mean "fps"?)'],
    ["a scene", (b) => (b.scenes[0].tranzition = {}), 'scenes.0: unknown key "tranzition" (did you mean "transition"?)'],
    ["a transition", (b) => (b.scenes[0].transition.blurr = true), 'scenes.0.transition: unknown key "blurr" (did you mean "blur"?)'],
    ["music", (b) => (b.music.volme = 0.5), 'music: unknown key "volme" (did you mean "volume"?)'],
    ["a beat", (b) => (b.scenes[0].beats[0].noet = "x"), 'scenes.0.beats.0: unknown key "noet" (did you mean "note"?)'],
    ["an element", (b) => (b.scenes[0].elements[0].rol = "title"), 'scenes.0.elements.0: unknown key "rol" (did you mean "role"?)'],
  ];
  it.each(cases)("is reported in %s with its path and a suggestion", (_, edit, message) => {
    expect(issues(edit)).toContain(message);
  });

  it("lists the known keys when none is close", () => {
    expect(issues((b) => (b.format.zzz = 1))).toContain('format: unknown key "zzz" (known: campaign, aspect, fps)');
  });

  it("is absent from every storyboard in the repo", () => {
    const projects = join(PKG_ROOT, "projects");
    const files = [...readdirSync(projects).map((p) => join(projects, p, "storyboard.json")), join(PKG_ROOT, "templates", "project", "storyboard.json")].filter(existsSync);
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      const parsed = parseStoryboard(JSON.parse(readFileSync(file, "utf8")));
      // Music-timed storyboards need their analysed track to resolve: only the key check matters here.
      expect(parsed.ok ? [] : parsed.issues.filter((i) => i.includes("unknown key")), file).toEqual([]);
    }
  });
});

describe("a project's theme.ts", () => {
  // Under build/ (gitignored) so `continuity` resolves, one directory per case: Node caches a module by its path.
  const made: string[] = [];
  afterAll(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

  function build(themeSource: string) {
    mkdirSync(join(PKG_ROOT, "build"), { recursive: true });
    const dir = mkdtempSync(join(PKG_ROOT, "build", "ct-theme-"));
    made.push(dir);
    mkdirSync(join(dir, "scenes"));
    writeFileSync(join(dir, "storyboard.json"), JSON.stringify({ title: "Theme", format: { aspect: "16:9" }, type: "litt", scenes: [{ id: "a", duration: 2, intent: "A fixture scene." }] }));
    writeFileSync(join(dir, "scenes", "a.tsx"), '/** @jsxImportSource preact */\nimport { scene, Stage } from "continuity";\nexport default scene({ view: () => <Stage /> });\n');
    writeFileSync(join(dir, "theme.ts"), themeSource);
    return buildProject("theme", { write: false, srcDir: dir });
  }

  it.each([
    ["only a named export", 'import { defineTheme } from "continuity";\nexport const theme = defineTheme("litt-dark");\n'],
    ["a default export that is no theme", 'export default { accent: "#ff0000" };\n'],
  ])("fails the build when it has %s", async (_, source) => {
    const b = await build(source);
    expect(b.ok).toBe(false);
    expect(b.findings.filter((f) => f.severity === "error")).toMatchObject([{ rule: "theme", message: expect.stringContaining('export default defineTheme("litt-dark"') }]);
  });

  it("keeps its brand kit when the storyboard says type litt", async () => {
    const b = await build('import { defineKit, defineTheme } from "continuity";\nexport default defineTheme("litt-dark", { type: defineKit("litt", { name: "acme", roles: { display: { weight: 600 } } }) });\n');
    expect(b.findings.filter((f) => f.severity === "error")).toEqual([]);
    expect(b.typeKit?.name).toBe("acme");
    expect(b.typeKit?.roles.display.weight).toBe(600);
  });
});
