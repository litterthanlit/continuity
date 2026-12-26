import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { boardRefs, lintSources } from "../src/lint/source.js";

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "ct-src-"));
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(join(dir, name, ".."), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  return dir;
}

describe("source lint (determinism outside this repo's ESLint)", () => {
  it("flags wall-clock, random and timer APIs with file:line and scene", () => {
    const dir = project({
      "scenes/hook.tsx": ["const a = Math.random();", "const b = Date.now();", "setTimeout(() => {}, 10);", "const d = new Date();"].join("\n"),
      "lib/x.ts": "requestAnimationFrame(() => {});\nconst p = performance.now();",
    });
    const f = lintSources(dir);
    expect(f.filter((x) => x.rule === "nondeterministic-api")).toHaveLength(6);
    expect(f.find((x) => x.message.startsWith("scenes/hook.tsx:2"))?.scene).toBe("hook");
    expect(f.every((x) => x.severity === "error")).toBe(true);
  });

  it("flags CSS animation/transition and Tailwind animate-*/transition classes", () => {
    const dir = project({
      "scenes/a.tsx": [
        `<div style={{ transition: "opacity 1s" }} />`,
        `<div class="flex animate-spin" />`,
        `<div className="transition-opacity" />`,
        "const css = `.x { animation: spin 1s }`;",
      ].join("\n"),
    });
    expect(lintSources(dir).filter((x) => x.rule === "css-animation")).toHaveLength(4);
  });

  it("flags an unclipped inline svg (edge pixels then depend on the worker's history)", () => {
    const dir = project({
      "scenes/a.tsx": [
        `<svg class="block overflow-visible" viewBox="0 0 10 10"><path d="M0 0L1 1Z" /></svg>`,
        `<svg style="overflow: visible" viewBox="0 0 10 10" />`,
        `<svg viewBox="0 0 10 10" class="block" />`,
        `<div class="overflow-visible" />`,
      ].join("\n"),
    });
    const f = lintSources(dir).filter((x) => x.rule === "svg-overflow");
    expect(f.map((x) => x.message.split(" ")[0])).toEqual(["scenes/a.tsx:1", "scenes/a.tsx:2"]);
  });

  it("ignores comments, URLs and look-alike identifiers", () => {
    const dir = project({
      "scenes/ok.tsx": [
        "// Math.random() would be wrong here",
        "/* setTimeout( */",
        `const url = "https://example.com/Date.now";`,
        `m.enter("x", "rise", { transition: undefined });`,
        `import { transitions } from "continuity";`,
        `<div class="translate-x-2 duration-label" />`,
      ].join("\n"),
    });
    expect(lintSources(dir)).toEqual([]);
  });
});

describe("source lint: litt's rules a class list can break (docs/decisions/0006)", () => {
  it("flags weights, case, gradients, radii, shadows, accent text and hex outside litt", () => {
    const dir = project({
      "scenes/x.tsx": [
        `<p class="font-semibold">a</p>`,
        `<p class="md:font-bold">b</p>`,
        `<p class="uppercase tracking-wide">c</p>`,
        `<p class="bg-gradient-to-r from-accent to-fg">d</p>`,
        `<div class="rounded-lg" />`,
        `<div class="rounded-[12px]" />`,
        `<div class="shadow-lg" />`,
        `<div class="drop-shadow-md" />`,
        `<span class="text-accent">e</span>`,
        `<div class="bg-[#ff0000]" />`,
        `<div style={{ color: "#fff" }} />`,
        `<div style="background: linear-gradient(90deg, red, blue)" />`,
      ].join("\n"),
    });
    const by = (r: string) => lintSources(dir).filter((x) => x.rule === r).length;
    expect(by("litt-weight")).toBe(2);
    expect(by("litt-case")).toBe(1);
    expect(by("litt-gradient")).toBe(2);
    expect(by("litt-radius")).toBe(2);
    expect(by("litt-shadow")).toBe(2);
    expect(by("litt-accent-text")).toBe(1);
    expect(by("litt-hex")).toBe(2);
    expect(lintSources(dir).every((x) => x.severity === "warning")).toBe(true);
  });

  it("a hand-made backdrop gradient is litt-gradient", () => {
    const rulesIn = (body: string) => lintSources(project({ "scenes/b.tsx": body })).map((x) => x.rule);
    expect(rulesIn(`<div class="absolute inset-0 bg-radial-[at_50%_0%] from-accent/20" />`)).toContain("litt-gradient");
    expect(rulesIn(`<div style={{ background: "linear-gradient(#000, #111)" }} />`)).toContain("litt-gradient");
    expect(rulesIn(`<div style={{ background: "radial-gradient(at 50% 0%, #000, #111)" }} />`)).toContain("litt-gradient");
  });

  it("passes litt's own vocabulary, and a deliberate litt-allow with its reason", () => {
    const dir = project({
      "scenes/ok.tsx": [
        `<Headline class="font-display font-title text-fg text-display" />`,
        `<Label class="font-label text-fg-subtle" />`,
        `<div class="rounded-control rounded-surface rounded-full rounded-t-surface shadow-raised shadow-float shadow-glow bg-data-blue-tint text-accent-fg" />`,
        `// litt-allow: litt-radius (the device bezel is the phone's own shape)`,
        `<div class="rounded-[68px]" />`,
        `<div class="rounded-[54px]" /> {/* litt-allow: litt-radius */}`,
        `<p>Issue #142 is fixed</p>`,
      ].join("\n"),
    });
    expect(lintSources(dir)).toEqual([]);
  });
});

it("allows palette definitions only in the project theme, keeping determinism checks", () => {
  const code = 'const ink = { fg: "#191817" };';
  const findings = lintSources(project({ "theme.ts": code + "\nMath.random();", "scenes/theme.ts": code }));
  expect(findings.filter(f => f.rule === "litt-hex").map(f => f.scene)).toEqual(["theme"]);
  expect(findings.some(f => f.rule === "nondeterministic-api")).toBe(true);
});

it.each([["js","import '../board/colors.js'"],["mts","export * from '../board/colors.js'"],["cjs","require('../board/colors')"]])("a helper under assets cannot import a board via %s",async(ext,code)=>{
  const dir=project({"scenes/a.tsx":"import '../assets/palette."+ext+"'",
    ["assets/palette."+ext]:code,"board/colors.js":"throw Error()"});
  expect((await boardRefs(dir)).some(f=>f.rule==="board-in-film" && f.message.includes("assets/palette"))).toBe(true);
});
it("checks literal paths but skips planning scripts",async()=>{
  const files={"board/notes.ts":"Math.random()","lib/board/x.ts":"export const x=1","scenes/a.tsx":"import '../lib/board/x'; const note='the board/room'"};
  expect(await boardRefs(project(files))).toEqual([]);
  expect(lintSources(project(files))).toEqual([]);
  for(const path of ["'./board/x'","'./Board/x'","'././board/file'","\u0060\u0024{root}/board/x\u0060"])
    expect((await boardRefs(project({...files,"theme.ts":"const src="+path})))[0].rule).toBe("board-in-film");
});

it("resolves imports through symbolic links before executing anything",async()=>{
  const {symlinkSync}=await import("node:fs");
  const dir=project({"board/data.ts":"export const x=0","scenes/s.tsx":"import '../helper';"});
  symlinkSync(join(dir,"board/data.ts"),join(dir,"helper.ts"));
  expect(await boardRefs(dir)).toContainEqual(expect.objectContaining({rule:"board-in-film"}));
});
