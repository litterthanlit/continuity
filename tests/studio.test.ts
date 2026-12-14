import { describe, expect, it } from "vitest";
import { buildProject } from "../src/build/build.js";
import { comparePilots } from "../src/cli/lib/contrast.js";
import { directionSchema, profiles } from "../src/themes/direction.js";
import { studioTheme, treatments } from "../src/themes/studio.js";
import { lintTimeline } from "../src/lint/timeline.js";

const brief = { reason: "Test", hook: "Start", action: "Turn", payoff: "Focus" };
describe("studio treatments", () => {
  it("applies real kits and motion without changing the product copy", async () => {
    const palettes = new Set<string>();
    const motions = new Set<string>();
    for (const name of Object.keys(profiles)) {
      const previewDirection = directionSchema.parse({ ...brief, profile: name, studio: true });
      const b = await buildProject("example-directions", { previewDirection, write: false });
      expect(b.findings.filter(f => f.severity === "error")).toEqual([]);
      const profile = previewDirection.profile;
      expect(b.storyboard?.register).toBe(profiles[profile].register);
      expect(b.typeKit?.name).toBe(treatments[profile].type);
      expect(b.theme?.colors.canvas).toBe(studioTheme(profile).colors.canvas);
      expect(b.elements.find(e => e.id === "focus.headline")?.ownText).toBe("Time to focus.");
      expect(lintTimeline(b).filter(f => f.severity !== "info")).toEqual([]);
      palettes.add(b.theme!.colors.canvas);
      motions.add(JSON.stringify(b.timeline!.scenes[0].tweens));
    }
    expect(palettes.size).toBe(6);
    expect(motions.size).toBe(6);
  }, 30000);

  it("preserves legacy direction and explicit palette choices", async () => {
    const previewDirection = directionSchema.parse({ ...brief, profile: "playful" });
    const base = await buildProject("example-directions", { previewDirection, write: false });
    expect(base.theme?.name).toBe("litt-dark");
    expect(base.typeKit?.name).toBe("litt");
    expect(base.direction?.treatment).toBeUndefined();
    const custom = await buildProject("example-directions", {
      previewDirection: { ...previewDirection, studio: true, theme: "litt-dark" }, write: false,
    });
    expect(custom.theme?.name).toBe("litt-dark");
    expect(custom.typeKit?.name).toBe("round");
  });

  it("flags matching frames, superficial changes and copy drift separately", () => {
    const a = { copy: ["Tempo"], typography: ["Geist"], motion: "rise", positions: [[0.1, 0.2]] };
    expect(comparePilots(a, a, true).warnings[0]).toMatch(/match/);
    const b = { ...a, typography: ["Fredoka"], positions: [[0.12, 0.2]] };
    expect(comparePilots(a, b, false)).toMatchObject({ typography: true, layout: false, warnings: [expect.stringContaining("repositioning")] });
    expect(comparePilots(a, { ...b, copy: ["Other"], motion: "pop", positions: [[0.6, 0.4]] }, false))
      .toMatchObject({ sameCopy: false, layout: true, motion: true, warnings: [expect.stringContaining("copy differs")] });
  });
});
