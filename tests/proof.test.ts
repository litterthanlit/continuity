import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildProject, type BuildResult } from "../src/build/build.js";
import { productProof, productSchema } from "../src/cli/lib/proof.js";
import { digest } from "../src/cli/lib/review.js";

describe("product evidence", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "ct-proof-"));
    vi.stubEnv("CT_PRODUCT_SHA256", undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  function fixture() {
    const dir = "projects/example-launch";
    cpSync(join(dir, "assets"), join(root, "assets"), { recursive: true });
    const path = join(root, "assets/product.json");
    const product = productSchema.parse(JSON.parse(readFileSync(path, "utf8")));
    const direction = JSON.parse(readFileSync(join(dir, "direction.json"), "utf8"));
    function pin() {
      writeFileSync(path, JSON.stringify(product));
      writeFileSync(join(root, "direction.json"), JSON.stringify({ ...direction, productSha256: digest(path) }));
    }
    const build = {
      theme: { name: product.brand.theme, colors: { ...product.brand.colors } },
      typeKit: { name: product.brand.type },
      elements: product.bindings.map(b => ({ id: b.element, ownText: b.text })),
    } as unknown as BuildResult;
    pin();
    return { build, direction, product, pin, path, rules: () => productProof(build, root).issues.map(i => i.rule) };
  }

  it("checks the actual compiled launch, including the saved animated mean", async () => {
    const build = await buildProject("example-launch", { write: false });
    expect(build.ok).toBe(true);
    const proof = productProof(build);
    expect(proof.issues).toEqual([]);
    expect(proof.inventory).toHaveLength(15);
    expect(proof.inventory).toContainEqual(expect.objectContaining({ element: "critic.mean", text: "4.2" }));
    const tween = build.timeline!.scenes.flatMap(s => s.tweens).find(t => t.target === "critic.mean" && t.props.counter)!;
    tween.props.counter = [0, 4.6];
    expect(productProof(build).issues).toContainEqual(expect.objectContaining({ rule: "proof-unmapped", element: "critic.mean" }));
  }, 30000);

  it("detects changed copy, UI, CTA and brand, and limits pilots to the requested scene", () => {
    const { build, rules } = fixture();
    expect(rules()).toEqual([]);
    for (const e of build.elements) if (/^(end|check)\./.test(e.id)) e.ownText = "Buy now";
    expect(rules().filter(r => r === "proof-copy")).toHaveLength(6);
    expect(productProof(build, root, "critic").issues).toEqual([]);
    build.theme!.colors.accent = "#000000";
    build.typeKit!.name = "other";
    expect(rules()).toEqual(expect.arrayContaining(["brand-color", "brand-theme"]));
  });

  it("keeps pending, illustrative and unsupported claims out of verified evidence", () => {
    const { direction, product, pin, rules } = fixture();
    product.bindings.find(b => b.element === "critic.mean")!.kind = "illustrative";
    direction.claims.push({ kind: "pending", text: "Fastest" }, { kind: "verified", text: "7x", source: "trust me" });
    pin();
    expect(rules().filter(r => r === "proof-source")).toHaveLength(2);
    expect(rules()).toContain("proof-pending");
  });

  it("checks the manifest, independent CI pin, and asset bytes", () => {
    const { path, rules, pin, product } = fixture();
    vi.stubEnv("CT_PRODUCT_SHA256", digest(path));
    writeFileSync(path, " ", { flag: "a" });
    expect(rules()).toContain("proof-pin");
    product.origin = "Replacement";
    pin();
    writeFileSync(join(root, product.assets[0].file), "changed");
    expect(rules()).toEqual(expect.arrayContaining(["proof-trust", "brand-asset"]));
  });

  it("rejects traversal and linked evidence", () => {
    const { product, pin, rules } = fixture();
    symlinkSync(root, join(root, "assets/link"));
    for (const file of ["assets/../direction.json", "assets/link/direction.json"]) {
      product.assets[0].file = file;
      pin();
      expect(rules()).toContain("proof-input");
    }
  });

  it("flags unnamed and retyped claims even without a direction or manifest", () => {
    const build = { elements: [{ id: "s.line", ownText: "Welcome" }] } as BuildResult;
    expect(productProof(build, root).issues).toEqual([]);
    build.unboundCopy = [{ scene: "s", text: "Save 50%" }];
    build.timeline = { scenes: [{ tweens: [{ target: "s.line", props: {}, tape: ["10x faster", "Welcome"] }] }] } as unknown as BuildResult["timeline"];
    expect(productProof(build, root).issues.map(i => i.rule)).toEqual(expect.arrayContaining(["proof-unnamed", "proof-unmapped"]));
  });
});
