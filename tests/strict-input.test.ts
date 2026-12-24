import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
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
