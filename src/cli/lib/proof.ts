import { existsSync, lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { BuildResult } from "../../build/build.js";
import { formatCounter } from "../../motion/evaluate.js";
import { projectDir } from "../../paths.js";
import type { Finding } from "../../spec/findings.js";
import { directionSchema } from "../../themes/direction.js";
import { digest } from "./review.js";

const line = z.string().trim().min(1).max(1000);
const asset = z.string().regex(/^assets\/(?:[\w-]+\/)*[\w-][\w.-]*$/);
export const productSchema = z.object({
  origin: line,
  brand: z.object({
    name: line, theme: line, type: line,
    colors: z.record(line, line).default({}),
  }).strict(),
  bindings: z.array(z.object({
    element: line, kind: z.enum(["brand", "cta", "ui", "claim", "illustrative"]),
    text: line, source: line,
  }).strict()).min(1),
  assets: z.array(z.object({ file: asset, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict()).default([]),
}).strict();

type Product = z.infer<typeof productSchema>;
const normalize = (text: string) => text.replace(/\s+/g, " ").trim();
const highRisk = /(?:\d[\d,.]*\s*(?:%|×|x\b|(?:million|billion|[kmb])?\s*(?:users?|customers?|teams?|downloads?|ms|requests? per second|faster|slower|cheaper|errors?|warnings?|jolts?|dead zones?)\b)|[$€£]\s*\d|\b(?:guaranteed|unlimited|best of \d+|number one)\b|#1\b|https?:\/\/|www\.)/i;

// Only a project-local, regular file may serve as evidence. Never follow a
// link through a parent directory or fetch a URL supplied by a project.
function localFile(root: string, file: string) {
  let path = root;
  for (const part of asset.parse(file).split("/")) {
    path = join(path, part);
    if (lstatSync(path).isSymbolicLink()) throw new Error("Linked evidence: " + file);
  }
  if (!lstatSync(path).isFile()) throw new Error("Expected a file: " + file);
  return path;
}

export function productProof(build: BuildResult, root = projectDir(build.slug), only?: string) {
  const issues: Finding[] = [];
  function issue(rule: string, message: string, element?: string) {
    issues.push({ source: "lint", severity: "error", rule, message, element, scene: element?.split(".")[0] });
  }
  const copy = new Map<string, Set<string>>();
  const required = new Map<string, string>();
  function add(id: string, text: string) {
    if (only && !id.startsWith(only + ".")) return;
    const value = normalize(text);
    if (!value) return;
    if (!copy.has(id)) copy.set(id, new Set());
    copy.get(id)!.add(value);
    if (highRisk.test(value)) required.set(id, "claim");
  }
  const animated = new Set(build.timeline?.scenes.flatMap(s => s.tweens.filter(t => t.counter || t.tape).map(t => t.target)));
  for (const e of build.elements) if (!animated.has(e.id)) add(e.id, e.ownText);
  for (const { scene, text } of build.unboundCopy ?? []) {
    if (only && scene !== only) continue;
    if (highRisk.test(text)) issue("proof-unnamed", "Give this claim a ct ID and a source: " + text.slice(0, 160), scene + ".scene");
  }
  // Inspect the completed values rather than just the counter placeholder
  // or the last phrase of a retype.
  for (const s of build.timeline?.scenes ?? []) {
    for (const t of s.tweens) {
      if (t.props.counter && t.counter) {
        const [from, to] = t.props.counter;
        if (from != null && from !== 0) add(t.target, formatCounter(from, t.counter));
        add(t.target, formatCounter(to, t.counter));
        required.set(t.target, "counter");
      }
      for (const phrase of t.tape ?? []) add(t.target, phrase);
    }
  }
  let product: Product | undefined;
  let sha256: string | undefined;
  const bindings = new Map<string, Product["bindings"][number]>();
  const bindingKey = (id: string, text: string) => JSON.stringify([id, normalize(text)]);
  try {
    const path = join(root, "direction.json");
    const direction = existsSync(path) ? directionSchema.parse(JSON.parse(readFileSync(path, "utf8"))) : undefined;
    const trusted = process.env.CT_PRODUCT_SHA256;
    if (trusted || direction?.productSha256 || existsSync(join(root, "assets/product.json"))) {
      const file = localFile(root, "assets/product.json");
      sha256 = digest(file);
      if (trusted && trusted !== sha256) issue("proof-trust", "Product evidence differs from CT_PRODUCT_SHA256");
      if (sha256 !== direction?.productSha256) issue("proof-pin", "Product evidence is new or changed. Review it before pinning direction.productSha256.");
      product = productSchema.parse(JSON.parse(readFileSync(file, "utf8")));
      const { brand } = product;
      if (build.theme?.name !== brand.theme || build.typeKit?.name !== brand.type) {
        issue("brand-theme", `Expected theme ${brand.theme} and type kit ${brand.type}`);
      }
      for (const [key, color] of Object.entries(brand.colors)) {
        const actual = build.theme?.colors[key as keyof typeof build.theme.colors];
        if (typeof actual !== "string" || actual.toLowerCase() !== color.toLowerCase()) issue("brand-color", `Expected ${key} = ${color}, received ${actual}`);
      }
      for (const a of product.assets) {
        if (digest(localFile(root, a.file)) !== a.sha256) issue("brand-asset", "Changed asset: " + a.file);
      }
      if (!product.bindings.some(b => b.kind === "brand")) issue("brand-missing", "Bind the product name to an on-screen element");
      for (const b of product.bindings) {
        if (only && !b.element.startsWith(only + ".")) continue;
        const key = bindingKey(b.element, b.text);
        if (bindings.has(key)) issue("proof-duplicate", "Duplicate evidence binding", b.element);
        bindings.set(key, b);
        if (b.kind === "brand" && b.text !== brand.name) issue("brand-name", "Expected " + brand.name, b.element);
        if (!copy.get(b.element)?.has(normalize(b.text))) issue("proof-copy", `Expected "${b.text}" from ${b.source}`, b.element);
        required.set(b.element, "bound copy");
      }
    }
    if (product || direction) {
      for (const e of build.elements) {
        if (only && !e.id.startsWith(only + ".")) continue;
        if (e.role === "cta" || /\.cta$/i.test(e.id)) required.set(e.id, "cta");
        if (e.role === "stat") required.set(e.id, "stat");
        if (e.role === "logo" || /\.wordmark$/i.test(e.id)) required.set(e.id, "brand");
      }
    }
    for (const c of direction?.claims ?? []) {
      if (c.kind === "pending") issue("proof-pending", "Unverified claim: " + c.text);
      if (c.kind !== "verified" || (only && !c.source!.startsWith(only + "."))) continue;
      const b = bindings.get(bindingKey(c.source!, c.text));
      if (!b || b.kind === "illustrative") issue("proof-source", "No matching product evidence for " + c.text);
    }
  } catch (e) {
    issue("proof-input", (e as Error).message);
  }
  const inventory = [];
  for (const [element, reason] of required) {
    if (!copy.has(element) && reason === "cta") issue("proof-cta", "Bind the CTA to its named text element", element);
    for (const text of copy.get(element) ?? []) {
      const b = bindings.get(bindingKey(element, text));
      inventory.push({ element, text, reason, kind: b?.kind, source: b?.source });
      if (!b || ((reason === "brand" || reason === "cta") && b.kind !== reason)) {
        issue("proof-unmapped", `Missing ${reason} evidence for "${text.slice(0, 160)}"`, element);
      }
    }
  }
  return { origin: product?.origin, sha256, inventory, issues };
}
