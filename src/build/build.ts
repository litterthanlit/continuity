import { extractFootage, planFootage } from "./footage.js";
import { boardRefs } from "../lint/source.js";
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { parseHTML } from "linkedom";
import { renderToString } from "preact-render-to-string";
import { campaignFrame } from "../spec/campaign.js";
import { directionSchema, resolveDirection, type Direction } from "../themes/direction.js";
import { sceneMusic } from "../audio/grid.js";
import { loadMusic, type Music } from "../audio/music.js";
import type { SceneDefinition } from "../index.js";
import { drainMissingText, textProxy, withScene, type SceneContext } from "../kit/context.js";
import { MotionBuilder } from "../motion/dsl.js";
import { splitModes } from "../motion/evaluate.js";
import { TRANSITION_DEFS, transitionTweens } from "../motion/transitions.js";
import type { LayerElement } from "../motion/layers.js";
import type { PartCounts, PropName, SceneTimeline, SplitMode, Timeline, Tween } from "../motion/types.js";
import { BUILD_DIR, PKG_ROOT, PROJECTS_DIR, WORK_ROOT, buildDir, projectDir, rel, resolveDep } from "../paths.js";
import type { Finding } from "../spec/findings.js";
import { ASPECTS, beatsOf, MusicSchema, musicStop, parseStoryboard, sceneTimings, type Storyboard } from "../spec/storyboard.js";
import { getTheme, type Theme } from "../themes/index.js";
import { resolveKit, getKit, type TypeKit } from "../themes/kits.js";
import { buildFamilies, classCandidates, compileCss, fontFaceCss, fontLoadList } from "./css.js";
import { FONT_CHANNELS, typeBaseOf } from "./typebase.js";
import { missingGlyphs } from "./glyphs.js";
import { sourceHash } from "./hash.js";
import { glBundle, runtimeBundle } from "./runtime-bundle.js";
import { cameraId, MAX_WEBGL_CONTEXTS, webglContextsMessage, type GlSpec } from "../gl/spec.js";

export interface ElementInfo {
  id: string;
  scene: string;
  tag: string;
  /** Full visible text (collapsed whitespace). */
  text: string;
  /** Text that belongs to this element rather than to animated descendants. */
  ownText: string;
  role?: string;
  split?: SplitMode;
  /** Decorative (data-layout-ignore) — skipped by text rules. */
  decor: boolean;
  /** Animatable ancestors (nearest first), whose motion also moves/hides this element. */
  ancestors: string[];
  /** Inside a UI-kit mockup (window, card, code…): text is imagery to glance at, not copy to read. */
  ui: boolean;
  /** The face it is drawn in (role, family, axis ranges) — for the axis lint rules. */
  font?: { role: string; family: string; category: string; ranges: Partial<Record<PropName, [number, number]>>; nowrap: boolean };
}

export interface BuildResult {
  ok: boolean;
  slug: string;
  dir: string;
  storyboard?: Storyboard;
  /** The analysed soundtrack, when the storyboard has `music`. */
  music?: Music;
  theme?: Theme;
  /** The video's type kit (scenes may override it with their own `type`). */
  typeKit?: TypeKit;
  timeline?: Timeline;
  elements: ElementInfo[];
  /** Static text outside any named element, including unlabelled UI. */
  unboundCopy?: { scene: string; text: string }[];
  partsEstimate: PartCounts;
  /** Scenes whose stage paints a moving gradient field: the contrast audit samples them through time. */
  fields: string[];
  /** Successfully planned footage intervals on the global delivery clock. */
  footage?: { scene: string; first: number; count: number }[];
  findings: Finding[];
  hash: string;
}

/** Element ids the build itself owns: the scene root, its camera and transition layers. */
const RESERVED = new Set(["scene", "camera", "reveal", "fx"]);
const OWN_LAYER = /\b(ct-scene|ct-camera|ct-reveal|ct-fx)\b/;
/** A share of the frame as a CSS percentage. */
const pct = (f: number) => `${Math.round(f * 1e6) / 1e4}%`;
const r4 = (n: number) => Math.round(n * 1e4) / 1e4;
/** A carried scene's backdrop bleeds this share of the frame past its travel (TransitionDef.bleed). */
const BLEED_MARGIN = 0.01;

export async function loadStoryboard(slug: string, srcDir = projectDir(slug)): Promise<{ storyboard?: Storyboard; music?: Music; findings: Finding[] }> {
  const file = join(srcDir, "storyboard.json");
  if (!existsSync(file)) {
    return { findings: [{ source: "schema", rule: "storyboard-missing", severity: "error", message: `projects/${slug}/storyboard.json not found` }] };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    return { findings: [{ source: "schema", rule: "storyboard-json", severity: "error", message: `storyboard.json is not valid JSON: ${(e as Error).message}` }] };
  }
  // The music is analysed before the storyboard resolves: scenes may be timed in its beats.
  let music: Music | undefined;
  const rawMusic = (raw as { music?: unknown } | null)?.music;
  const spec = rawMusic === undefined ? undefined : MusicSchema.safeParse(rawMusic);
  if (spec?.success) {
    try {
      music = await loadMusic(srcDir, spec.data);
    } catch (e) {
      return { findings: [{ source: "schema", rule: "music", severity: "error", message: (e as Error).message, suggestion: "music.src must be an audio file inside the project (WAV keeps timing sample-exact)" }] };
    }
  }
  const parsed = parseStoryboard(raw, { grid: music?.grid });
  if (!parsed.ok) {
    return {
      findings: parsed.issues.map((m) => ({ source: "schema" as const, rule: "storyboard", severity: "error" as const, message: m })),
    };
  }
  const stop = music && musicStop(parsed.value, music.grid);
  // After the stop the beat is not heard: the grid's span ends there, so the beat rules stop too.
  if (music && stop && "at" in stop) music = { ...music, stopAt: stop.at, grid: { ...music.grid, span: [music.grid.span[0], Math.min(music.grid.span[1], stop.at)] } };
  return { storyboard: parsed.value, music, findings: [] };
}

/** `export default` of a user module; unwraps the double default a CommonJS-compiled module yields. */
function defaultExport<T>(mod: { default?: unknown }): T | undefined {
  const d = mod.default as { default?: unknown; __esModule?: boolean } | undefined;
  return (d && typeof d === "object" && "default" in d && !("view" in d) && !("colors" in d) ? d.default : d) as T | undefined;
}

async function loadTheme(srcDir: string, name: string): Promise<Theme> {
  const file = join(srcDir, "theme.ts");
  if (existsSync(file)) {
    const theme = defaultExport<Theme>(await import(pathToFileURL(file).href));
    const colors = (theme as Partial<Theme> | undefined)?.colors;
    if (theme && typeof colors === "object" && colors !== null) return theme;
    throw new Error(`${rel(file)} has no default export that is a theme: write \`export default defineTheme("litt-dark", { … })\``);
  }
  return getTheme(name);
}

const collapse = (s: string) => s.replace(/\s+/g, " ").trim();

function fontInfo(el: unknown, kit: TypeKit): NonNullable<ElementInfo["font"]> {
  const b = typeBaseOf(el as Parameters<typeof typeBaseOf>[0], kit);
  return { role: b.role, family: b.family.family, category: b.family.category, ranges: b.ranges, nowrap: b.nowrap };
}

function graphemeCount(s: string): number {
  const seg = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  let n = 0;
  for (const g of seg.segment(s)) if (!/\s/.test(g.segment)) n++;
  return n;
}

/** Part counts for a split element, estimated from its rendered HTML (lines are a heuristic). */
export function estimateParts(node: Element): { chars: number; words: number; lines: number } {
  const text = collapse(node.textContent ?? "");
  const words = text ? text.split(" ").length : 0;
  const brs = (node.querySelectorAll("br") as unknown as unknown[]).length;
  return { chars: graphemeCount(text), words, lines: Math.max(1, brs + 1, Math.min(4, Math.round(words / 4))) };
}

function errMsg(e: unknown): string {
  const err = e as Error;
  const firstFrame = err.stack?.split("\n").find((l) => l.includes(PROJECTS_DIR))?.trim();
  if (!firstFrame) return err.message;
  const where = firstFrame.replace(/^at\s+/, "").replace(/\(?(?:file:\/\/)?(\/[^:)]+)/, (_, p: string) => rel(p));
  return `${err.message} (${where.replace(/\)$/, "")})`;
}

/**
 * The output dir is deleted and rewritten on every build. Refuse one that is, or holds, the repo,
 * the projects dir, the build dir or the project's sources, or that sits inside those sources.
 */
export function assertDisposable(dir: string, src: string): void {
  const out = resolve(dir);
  const holds = (outer: string, inner: string) => {
    const r = relative(outer, inner);
    return !(r === ".." || r.startsWith(".." + sep) || isAbsolute(r));
  };
  for (const keep of [WORK_ROOT, PROJECTS_DIR, BUILD_DIR, resolve(src)]) {
    if (holds(out, keep)) throw new Error(`refusing to build into ${out}: that would delete ${keep}`);
  }
  if (holds(resolve(src), out)) throw new Error(`refusing to build into ${out}: it is inside the project's sources`);
}

/**
 * Compile a project (storyboard + scene files + theme) into a plain HyperFrames
 * composition under build/<slug>/. Pure-code in, deterministic HTML out.
 */
export async function buildProject(
  slug: string,
  opts: {
    write?: boolean;
    srcDir?: string;
    outDir?: string;
    /** Temporary treatment for isolated art direction tests. */
    previewDirection?: Direction;
    /** Build only this scene; the others become timed placeholders (isolates parallel scene-builders). */
    only?: string;
    draft?: { storyboard: Storyboard; music?: Music; scenes: ReadonlyMap<string, SceneDefinition> };
  } = {},
): Promise<BuildResult> {
  const write = opts.write ?? true;
  const src = opts.srcDir ?? projectDir(slug);
  const dir = opts.outDir ?? buildDir(slug);
  const findings: Finding[] = [];
  const draft = opts.draft;
  if (draft && (!opts.outDir || resolve(dir) === resolve(buildDir(slug)))) throw new Error("a draft needs its own output folder");
  const hash = draft ? "draft" : sourceHash(slug, src).combined;
  const empty = { ok: false, slug, dir, elements: [], partsEstimate: {}, fields: [], hash };
  if (!existsSync(src)) {
    return { ...empty, findings: [{ source: "build", rule: "project-missing", severity: "error", message: `${rel(src)} does not exist (try: npx ct new ${slug})` }] };
  }

  const { storyboard: sb, music, findings: sbFindings } = draft
    ? { storyboard: structuredClone(draft.storyboard), music: structuredClone(draft.music), findings: [] }
    : await loadStoryboard(slug, src);
  findings.push(...sbFindings);
  if (!sb) return { ...empty, findings };
  findings.push(...await boardRefs(src));
  if (findings.some(f => !draft || !f.scene || f.rule !== "scene-import")) return { ...empty, findings };
  const broken = new Set(findings.filter(f => f.rule === "scene-import").map(f => f.scene));

  let direction;
  try {
    const file = join(src, "direction.json");
    const chosen = opts.previewDirection ?? (existsSync(file) ? directionSchema.parse(JSON.parse(readFileSync(file, "utf8"))) : undefined);
    if (chosen) {
      direction = resolveDirection(chosen);
      if (chosen.theme) sb.theme = chosen.theme;
    }
  } catch (e) {
    return { ...empty, storyboard: sb, findings: [{ source: "build", rule: "direction", severity: "error", message: errMsg(e) }] };
  }
  let theme: Theme;
  let kit: TypeKit;
  try {
    theme = await loadTheme(src, sb.theme);
    kit = resolveKit(theme, sb.type);
  } catch (e) {
    findings.push({ source: "build", rule: "theme", severity: "error", message: errMsg(e) });
    return { ...empty, storyboard: sb, findings };
  }
  // Per-scene kit overrides (scoped CSS under [data-ct-type]); the same kit as the video's is no override.
  const sceneKit = new Map<string, TypeKit>();
  for (const sc of sb.scenes) if (sc.type && sc.type !== kit.name) sceneKit.set(sc.id, getKit(sc.type));
  const sceneKits = [...new Map([...sceneKit.values()].map((k) => [k.name, k])).values()];

  const { width, height } = ASPECTS[sb.format.aspect];
  const timings = sceneTimings(sb);
  const scenes = new Map<string, SceneTimeline>();
  const sections: string[] = [];
  /** Each scene's rendered view, for transitions that carry an element across the cut. */
  const views = new Map<string, string>();
  drainMissingText();

  // Built alone (`only`), a scene's neighbours are placeholders: a morph has nothing to carry, so it
  // crossfades; a layered push or carry has no elements to layer, so it moves the planes only.
  const transitionOf = (i: number) => {
    const t = sb.scenes[i].transition;
    if (!t || (!opts.only && !draft)) return t;
    if (t.pairs?.length) return { ...t, pairs: [] };
    if (t.layers) return { ...t, layers: false };
    return t;
  };
  /**
   * A scene's elements for a layered handoff: storyboard elements with a role that are in its
   * rendered view and not inside another one that takes the handoff (a child rides its parent). A
   * role-less wrapper rides the plane and does not hold back the elements inside it.
   */
  const layerElements = (i: number): LayerElement[] => {
    const sc = sb.scenes[i];
    const doc = parseHTML(`<!doctype html><html><body>${views.get(sc.id) ?? ""}</body></html>`).document;
    const listed = new Set(sc.elements.filter((e) => e.role).map((e) => `${sc.id}.${e.id}`));
    return sc.elements.flatMap((e) => {
      const node = doc.querySelector(`[data-ct="${sc.id}.${e.id}"]`) as unknown as HTMLElement | null;
      if (!e.role || !node) return [];
      for (let p = node.parentElement; p; p = p.parentElement) if (listed.has(p.getAttribute?.("data-ct") ?? "")) return [];
      return [{ id: e.id, role: e.role, ...(e.anchor ? { anchor: e.anchor } : {}) }];
    });
  };

  /** How far scene i's backdrop bleeds past its root for the travelling joins on either side of it (TransitionDef.bleed). */
  const bleedOf = (i: number): { x: number; y: number } | undefined => {
    const b = { x: 0, y: 0 };
    for (const [k, side] of [[i - 1, "in"], [i, "out"]] as const) {
      const spec = k >= 0 && k < sb.scenes.length - 1 ? transitionOf(k) : undefined;
      const def = spec && TRANSITION_DEFS[spec.type].bleed?.(spec);
      if (def) b[def.axis] = Math.max(b[def.axis], def[side]);
    }
    if (!b.x && !b.y) return undefined;
    // A little past the travel, so the bleed's own edge never lands on the frame's at the extreme frame.
    return { x: b.x && r4(b.x + BLEED_MARGIN), y: b.y && r4(b.y + BLEED_MARGIN) };
  };

  for (const [index, sc] of sb.scenes.entries()) {
    const timing = timings.scenes[index];
    const file = join(src, "scenes", `${sc.id}.tsx`);
    const beats = beatsOf(sc);
    const tl: SceneTimeline = { scene: sc.id, start: timing.start, duration: sc.duration, beats, tweens: [], loops: [] };
    scenes.set(sc.id, tl);
    let inner = `<div class="absolute inset-0 grid place-items-center text-title text-danger">missing scene ${sc.id}</div>`;
    if (broken.has(sc.id) || (opts.only && opts.only !== sc.id)) {
      inner = `<div class="absolute inset-0 bg-canvas"></div>`;
    } else if (!draft?.scenes.has(sc.id) && !existsSync(file)) {
      findings.push({ source: "build", rule: "scene-missing", severity: "error", scene: sc.id, message: `scenes/${sc.id}.tsx not found in ${rel(src)}` });
    } else {
      let def: SceneDefinition | undefined;
      let loaded = false;
      try {
        def = draft?.scenes.get(sc.id) ?? defaultExport<SceneDefinition>(await import(pathToFileURL(file).href));
        loaded = true;
      } catch (e) {
        const msg = errMsg(e);
        const cjs = /require\(\)|ERR_REQUIRE|exports is not defined/.test(msg);
        findings.push({
          source: "build",
          rule: "scene-import",
          severity: "error",
          scene: sc.id,
          message: msg,
          ...(cjs ? { suggestion: `scene files must load as ES modules: add ${rel(join(PROJECTS_DIR, "package.json"))} with {"type":"module"} (npx ct init does this)` } : {}),
        });
      }
      // A file that loads but exports no scene (no default export, or one without a view) is an error
      // too: left alone, the film would render the "missing scene" placeholder and still build.
      if (loaded && typeof def?.view !== "function") {
        findings.push({ source: "build", rule: "scene-export", severity: "error", scene: sc.id, message: `scenes/${sc.id}.tsx must \`export default scene({ view, motion })\`` });
        def = undefined;
      }
      if (def) {
        const ctx: SceneContext = {
          id: sc.id,
          text: textProxy(sc.id, sc.text),
          aspect: sb.format.aspect,
          campaign: sb.format.campaign && {
            seconds: sb.format.campaign.seconds, intent: sb.format.campaign.intent,
            start: timing.start, safe: campaignFrame(sb.format.aspect),
          },
          width,
          height,
          portrait: height > width,
          landscape: width > height,
          square: width === height,
          theme,
          direction,
          typeKit: sceneKit.get(sc.id) ?? kit,
          beats,
          duration: sc.duration,
          index,
          total: sb.scenes.length,
        };
        try {
          inner = withScene(ctx, () => renderToString(def!.view(ctx)));
        } catch (e) {
          findings.push({ source: "build", rule: "view", severity: "error", scene: sc.id, message: `view failed: ${errMsg(e)}` });
        }
        if (def.motion) {
          const viewDoc = parseHTML(`<!doctype html><html><body>${inner}</body></html>`).document;
          const partsOf = (target: string, mode: SplitMode) => {
            const node = viewDoc.querySelector(`[data-ct="${target}"]`);
            return node ? estimateParts(node as unknown as Element)[mode] : undefined;
          };
          const baseOf = (target: string) => {
            const node = viewDoc.querySelector(`[data-ct="${target}"]`);
            return node ? typeBaseOf(node as unknown as Parameters<typeof typeBaseOf>[0], ctx.typeKit) : undefined;
          };
          const dataOf = (target: string) => {
            const node = viewDoc.querySelector(`[data-ct="${target}"]`);
            if (!node) return undefined;
            const out: Record<string, string> = {};
            for (const a of [...node.attributes]) if (a.name.startsWith("data-ct-")) out[a.name.slice(8)] = a.value;
            return out;
          };
          const mb = new MotionBuilder(sc.id, sc.duration, beats, partsOf, baseOf, { width, height }, music && sceneMusic(music.grid, timing.start, sc.duration, sb.format.fps), dataOf);
          try {
            def.motion(mb, ctx);
          } catch (e) {
            findings.push({ source: "build", rule: "motion", severity: "error", scene: sc.id, message: errMsg(e) });
          }
          tl.tweens.push(...mb.tweens);
          tl.loops.push(...mb.loops);
          // Font channels start from the element's settled face, not from neutral values.
          for (const t of [...mb.tweens, ...mb.loops]) {
            const props = "props" in t ? Object.keys(t.props) : [t.prop];
            const font = props.filter((p) => p in FONT_CHANNELS) as PropName[];
            if (!font.length) continue;
            const b = baseOf(t.target);
            if (!b) continue;
            tl.bases ??= {};
            const entry = (tl.bases[t.target] ??= {});
            for (const p of font) entry[p] = b.values[p];
          }
        }
      }
    }
    views.set(sc.id, inner);
    // Layers the incoming transition needs: a reveal wrapper (mask) and/or an overlay above the scene.
    const incoming = index > 0 ? transitionOf(index - 1) : undefined;
    const layers = incoming ? TRANSITION_DEFS[incoming.type].layers : undefined;
    // Scenes stack in order (two steps apart); one that comes in `under` sits just below the one before it.
    const z = layers?.under?.(incoming!) ? 2 * index - 1 : 2 * (index + 1);
    let body = `<div class="ct-camera" data-ct="${sc.id}.camera" data-layout-allow-overflow>${inner}</div>`;
    if (layers?.reveal) body = `<div class="ct-reveal" data-ct="${sc.id}.reveal" data-layout-allow-overflow style="position:absolute;inset:0">${body}</div>`;
    if (incoming && layers?.fx) {
      const out = sb.scenes[index - 1].id;
      const fx = layers.fx(incoming, {
        out,
        into: sc.id,
        html: (id) => {
          const view = views.get(id.slice(0, id.indexOf(".")));
          if (!view) return undefined;
          return (parseHTML(`<!doctype html><html><body>${view}</body></html>`).document.querySelector(`[data-ct="${id}"]`) as unknown as Element | null)?.outerHTML;
        },
      });
      body += `<div class="ct-fx" data-ct="${sc.id}.fx" data-layout-ignore aria-hidden="true" style="${fx.style}">${fx.inner}</div>`;
    }
    const bleed = bleedOf(index);
    const bleedStyle = bleed ? `;--ct-bleed-x:${pct(bleed.x)};--ct-bleed-y:${pct(bleed.y)}` : "";
    sections.push(
      `<section id="sc-${sc.id}" class="clip ct-scene" data-ct-scene="${sc.id}" data-ct="${sc.id}.scene" ` +
        (sceneKit.has(sc.id) ? `data-ct-type="${sceneKit.get(sc.id)!.name}" ` : "") +
        (bleed ? "data-ct-bleed " : "") +
        `data-start="${timing.start}" data-duration="${sc.duration}" data-layout-allow-overflow style="z-index:${z}${bleedStyle}">` +
        `${body}</section>`,
    );
  }

  if (opts.only && !sb.scenes.some((s) => s.id === opts.only)) {
    findings.push({ source: "build", rule: "scene-unknown", severity: "error", message: `no scene "${opts.only}" in the storyboard` });
  }

  const addBleed = (i: number, window: [number, number]) => {
    const tl = scenes.get(sb.scenes[i].id)!;
    const b = bleedOf(i)!;
    tl.bleed = { x: b.x, y: b.y, windows: [...(tl.bleed?.windows ?? []), window] };
  };
  // Scene transitions become tweens on the scene roots.
  sb.scenes.forEach((sc, i) => {
    const spec = transitionOf(i);
    if (!spec || i === sb.scenes.length - 1) return;
    const next = sb.scenes[i + 1];
    const elements = spec.layers ? { out: layerElements(i), in: layerElements(i + 1) } : undefined;
    const t = transitionTweens(spec, { id: sc.id, duration: sc.duration }, { id: next.id }, { width, height, fps: sb.format.fps }, elements);
    scenes.get(sc.id)!.tweens.push(...t.out);
    scenes.get(next.id)!.tweens.unshift(...t.in);
    // A travelling root lets its backdrop bleed while it moves: the outgoing one into the cut, the incoming one after it.
    if (TRANSITION_DEFS[spec.type].bleed) {
      const roots = (list: Tween[], id: string) => list.filter((tw) => tw.target === `${id}.scene`);
      const outRoots = roots(t.out, sc.id);
      const inRoots = roots(t.in, next.id);
      if (outRoots.length) addBleed(i, [Math.min(...outRoots.map((tw) => tw.start)), sc.duration]);
      if (inRoots.length) addBleed(i + 1, [0, Math.max(...inRoots.map((tw) => tw.start + tw.duration))]);
    }
  });

  for (const key of drainMissingText()) {
    const [scene, el] = key.split(".");
    findings.push({
      source: "build",
      rule: "text-missing",
      severity: "error",
      scene,
      element: key,
      message: `view reads text.${el} but the storyboard scene "${scene}" has no text.${el}`,
      suggestion: `add "${el}": "…" to scenes[${scene}].text in storyboard.json`,
    });
  }

  const timeline: Timeline = {
    version: 1,
    fps: sb.format.fps,
    width,
    height,
    duration: timings.duration,
    scenes: sb.scenes.map((s) => scenes.get(s.id)!),
  };

  // ---- DOM post-processing: element registry, split markers, target validation.
  const rootHtml =
    `<div id="root" data-composition-id="root" data-width="${width}" data-height="${height}" data-fps="${sb.format.fps}" ` +
    `data-start="0" data-duration="${timings.duration}" data-no-timeline style="width:${width}px;height:${height}px">` +
    sections.join("\n") +
    (music ? audioElement(music, timings.duration) : "") +
    `</div>`;
  const { document } = parseHTML(`<!doctype html><html><head></head><body>${rootHtml}</body></html>`);
  const roleOf = new Map<string, string>();
  for (const s of sb.scenes) for (const e of s.elements) if (e.role) roleOf.set(`${s.id}.${e.id}`, e.role);

  // Walk actual text nodes. Subtracting descendant strings loses duplicate
  // words and can fabricate a claim when an animated element is nested.
  function ownedCopy(node: Element): string {
    return Array.from(node.childNodes, child => {
      if (child.nodeType === 3) return child.textContent;
      if (child.nodeType !== 1) return "";
      const el = child as Element;
      if (el.matches("script,style")) return "";
      const id = el.getAttribute("data-ct");
      if (id && !RESERVED.has(id.slice(id.indexOf(".") + 1))) return " ";
      return ownedCopy(el);
    }).join("");
  }

  const elements: ElementInfo[] = [];
  const seen = new Map<string, number>();
  const fontTargets = new Set(timeline.scenes.flatMap((sc) => Object.keys(sc.bases ?? {})));
  for (const el of document.querySelectorAll("[data-ct]") as unknown as HTMLElement[]) {
    const id = el.getAttribute("data-ct")!;
    seen.set(id, (seen.get(id) ?? 0) + 1);
    const [scene, local] = [id.slice(0, id.indexOf(".")), id.slice(id.indexOf(".") + 1)];
    if (RESERVED.has(local)) {
      if (!OWN_LAYER.test(el.getAttribute("class") ?? "")) {
        findings.push({ source: "build", rule: "reserved-id", severity: "error", scene, element: id, message: `ct="${local}" is reserved for the scene's own layers (${[...RESERVED].join(", ")})`, suggestion: "rename the element" });
      }
      continue;
    }
    const ancestors: string[] = [];
    for (let p = el.parentElement; p; p = p.parentElement) {
      const pid = p.getAttribute?.("data-ct");
      if (pid) ancestors.push(pid);
    }
    elements.push({
      id,
      scene,
      tag: el.tagName.toLowerCase(),
      text: collapse(el.textContent ?? ""),
      ownText: collapse(ownedCopy(el)),
      role: roleOf.get(id),
      decor: el.hasAttribute("data-layout-ignore") || Boolean(el.closest("[data-layout-ignore]")),
      ancestors,
      ui: Boolean(el.closest("[data-ct-ui]")),
      ...(fontTargets.has(id) ? { font: fontInfo(el, sceneKit.get(scene) ?? kit) } : {}),
    });
  }
  // Validate local DOM endpoints before starting a browser. A connection is a
  // result of layout and cannot itself be an input to another connection.
  const paths = Array.from(document.querySelectorAll("[data-ct-connection]"));
  const linkIds = new Set(paths.map(p => p.getAttribute("data-ct")));
  for (const path of paths) {
    const element = path.getAttribute("data-ct")!;
    const scene = path.closest("[data-ct-scene]")!.getAttribute("data-ct-scene")!;
    const { from, to } = JSON.parse(path.getAttribute("data-ct-connection")!);
    for (const id of [from, to]) {
      if (!seen.has(id) || linkIds.has(id) || !id.startsWith(scene + ".") || RESERVED.has(id.slice(scene.length + 1)))
        findings.push({ source: "build", rule: "connection-target", severity: "error", scene, element, message: element + " needs a local scene element at " + id });
    }
  }
  // GL shots: their objects and camera are timeline targets without DOM elements of their own.
  const glTargets = new Set<string>();
  for (const canvas of document.querySelectorAll("[data-ct-gl]") as unknown as HTMLElement[]) {
    const spec = JSON.parse(canvas.getAttribute("data-ct-gl")!) as GlSpec;
    const scene = spec.id.slice(0, spec.id.indexOf("."));
    for (const id of [...spec.objects.map((o) => o.id), cameraId(spec)]) {
      seen.set(id, (seen.get(id) ?? 0) + 1);
      glTargets.add(id);
      elements.push({ id, scene, tag: "gl", text: "", ownText: "", decor: true, ancestors: [spec.id], ui: false });
    }
  }
  // Each GL shot and each gradient field holds a WebGL context; Chrome drops the oldest past its cap.
  const shots = document.querySelectorAll("canvas[data-ct-gl]").length;
  const fieldCount = document.querySelectorAll("canvas[data-ct-gradient]").length;
  if (shots + fieldCount > MAX_WEBGL_CONTEXTS) {
    findings.push({ source: "build", rule: "webgl-contexts", severity: "error", message: webglContextsMessage(shots, fieldCount), suggestion: 'keep the field for the hero and the end card; give the other scenes bg="solid"' });
  }
  const fields = (Array.from(document.querySelectorAll("[data-ct-scene]")) as unknown as HTMLElement[])
    .filter((sec) => sec.querySelector("canvas[data-ct-gradient]"))
    .map((sec) => sec.getAttribute("data-ct-scene")!);
  for (const [id, n] of seen) {
    if (n > 1) findings.push({ source: "build", rule: "duplicate-ct", severity: "error", element: id, message: `${n} elements share ct="${id}" — ids must be unique within a scene` });
  }
  const GL_PROPS = new Set(["x", "y", "z", "rotateX", "rotateY", "rotate", "scale"]);
  for (const tl of timeline.scenes) {
    for (const t of tl.tweens) {
      const off = glTargets.has(t.target) ? Object.keys(t.props).filter((p) => !GL_PROPS.has(p)) : [];
      if (off.length) findings.push({ source: "build", rule: "gl-prop", severity: "error", scene: tl.scene, element: t.target, message: `${t.target} is a GL object: it moves (x, y, z, rotateX, rotateY, rotate, scale) but cannot animate ${off.join(", ")}`, suggestion: "fade or mask the <Gl> canvas itself, or cut to the next shot" });
    }
  }

  const byId = new Map(elements.map((e) => [e.id, e]));
  const partsEstimate: PartCounts = {};
  for (const tl of timeline.scenes) {
    for (const t of [...tl.tweens, ...tl.loops]) {
      const local = t.target.slice(t.target.indexOf(".") + 1);
      if (RESERVED.has(local)) continue;
      if (!byId.has(t.target) && !seen.has(t.target)) {
        findings.push({
          source: "build",
          rule: "target-missing",
          severity: "error",
          scene: tl.scene,
          element: t.target,
          message: `motion targets "${local}" but no element in scene "${tl.scene}" has ct="${local}"`,
          suggestion: `add ct="${local}" to the element in scenes/${tl.scene}.tsx, or fix the name`,
        });
      }
    }
    for (const [target, { mode, mask }] of splitModes(tl)) {
      const conflicting = tl.tweens.find((t) => t.target === target && t.split && t.split !== mode);
      if (conflicting) {
        findings.push({ source: "build", rule: "split-conflict", severity: "error", element: target, message: `"${target}" is split as both ${mode} and ${conflicting.split}; use one split mode per element` });
      }
      const node = document.querySelector(`[data-ct="${target}"]`);
      if (!node) continue;
      node.setAttribute("data-ct-split", mode);
      if (mask) node.setAttribute("data-ct-mask", "");
      const info = byId.get(target);
      if (info) info.split = mode;
      partsEstimate[target] = estimateParts(node as unknown as Element);
    }
  }

  const unboundCopy: { scene: string; text: string }[] = [];
  // Every visible character must be drawable by a vendored font (determinism).
  for (const sec of document.querySelectorAll("[data-ct-scene]") as unknown as HTMLElement[]) {
    const sceneId = sec.getAttribute("data-ct-scene")!;
    const text = collapse(ownedCopy(sec));
    if (text) unboundCopy.push({ scene: sceneId, text });
    const missing = missingGlyphs(sec.textContent ?? "", buildFamilies([sceneKit.get(sceneId) ?? kit]));
    if (missing.length) {
      findings.push({
        source: "build",
        rule: "glyph-missing",
        severity: "error",
        scene: sceneId,
        message: `no vendored font has a glyph for ${missing.map((c) => `"${c}" (U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")})`).join(", ")} — it would render in a random system font`,
        suggestion: "use a character the theme fonts cover, or draw it as an inline SVG icon",
      });
    }
  }

  const clips = await planFootage(document, src, timeline, findings);
  const footage = clips.map(({ scene, strip: { first, count } }) => ({ scene, first, count }));
  const body = document.querySelector("#root")!.outerHTML;
  const ok = !findings.some((f) => f.severity === "error");
  const result: BuildResult = { ok, slug, dir, storyboard: sb, music, theme, typeKit: kit, timeline, elements, unboundCopy, partsEstimate, fields, footage, findings, hash };
  if (!write) return result;

  // ---- Emit the HyperFrames project.
  assertDisposable(dir, src);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "fonts"), { recursive: true });
  const families = buildFamilies([kit, ...sceneKits]);
  for (const fam of families) {
    for (const face of fam.faces) copyFileSync(resolveDep(face.file), join(dir, "fonts", basename(face.file)));
  }
  const assets = join(src, "assets");
  if (existsSync(assets)) cpSync(assets, join(dir, "assets"), { recursive: true });
  if (music) {
    mkdirSync(dirname(join(dir, music.spec.src)), { recursive: true });
    copyFileSync(music.file, join(dir, music.spec.src));
  }

  if (ok && clips.length) {
    await extractFootage(clips, dir, timeline.fps, findings);
    if (findings.some(f => f.severity === "error")) return { ...result, ok: false };
  }

  const css = fontFaceCss(families) + "\n" + (await compileCss(theme, kit, sceneKits, classCandidates(body), PKG_ROOT, height > width));
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=${width}, height=${height}">
<title>${escapeHtml(sb.title)}</title>
<style>
${css}
</style>
</head>
<body>
${body}
<script src="ct-data.js"></script>
${glTargets.size ? '<script src="continuity-gl.js"></script>\n' : ""}<script src="continuity-motion.js"></script>
</body>
</html>
`;
  writeFileSync(join(dir, "index.html"), html);
  writeFileSync(join(dir, "ct-data.js"), `window.__CT__ = ${JSON.stringify({ timeline, fonts: fontLoadList(families) })};\n`);
  writeFileSync(join(dir, "continuity-motion.js"), await runtimeBundle());
  if (glTargets.size) writeFileSync(join(dir, "continuity-gl.js"), await glBundle());
  // Not named *.motion.json on purpose: HyperFrames auto-runs sidecars and each
  // assertion costs ~10s of timeline sweeping. `ct check --deep` activates it.
  writeFileSync(join(dir, "motion-assertions.json"), JSON.stringify(motionAssertions(timeline, elements), null, 2) + "\n");
  writeFileSync(
    join(dir, "manifest.json"),
    JSON.stringify({ slug, hash, title: sb.title, format: sb.format, width, height, duration: timings.duration, scenes: timings.scenes, elements, partsEstimate }, null, 2) + "\n",
  );
  return result;
}

/** A stop's fade when none is asked for: long enough to take the click off, too short to hear. */
const DECLICK = 0.01;

/**
 * The soundtrack as a HyperFrames audio clip: it plays from `start` for as long as the video, the
 * track and any `stop` allow, from `offset` into the track; the render mixes it into the file.
 */
export function audioElement(m: Music, videoDuration: number): string {
  const { start, offset, volume, fadeIn, src } = m.spec;
  const fadeOut = m.spec.fadeOut ?? (m.stopAt !== undefined ? DECLICK : undefined);
  const duration = Math.round(Math.min(Math.min(videoDuration, m.stopAt ?? Infinity) - start, m.analysis.duration - offset) * 1000) / 1000;
  if (!(duration > 0)) return "";
  const attrs = [
    `id="ct-music"`,
    `data-ct-music`,
    `src="${escapeHtml(src)}"`,
    `data-start="${start}"`,
    `data-duration="${duration}"`,
    offset ? `data-media-start="${offset}"` : "",
    `data-volume="${volume}"`,
    fadeIn ? `data-fade-in="${fadeIn}"` : "",
    fadeOut ? `data-fade-out="${fadeOut}"` : "",
    `preload="auto"`,
  ].filter(Boolean);
  return `<audio ${attrs.join(" ")}></audio>`;
}

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * HyperFrames `*.motion.json` sidecar generated from the timeline: every
 * element that fades in on its own must be visible by the end of its entrance,
 * and entrances must land in the declared order.
 */
export function motionAssertions(timeline: Timeline, elements: ElementInfo[]) {
  const known = new Set(elements.map((e) => e.id));
  const assertions: Array<Record<string, unknown>> = [];
  for (const sc of timeline.scenes) {
    // An entrance ends when everything that starts with its fade has finished: a cut-on (a
    // zero-length fade) with a move is not visible "by" its zero-length end, at HyperFrames' sampling.
    const frame = 1 / timeline.fps;
    const endOf = (t: Tween) =>
      Math.max(...sc.tweens.filter((u) => u.target === t.target && u.kind === "enter" && Math.abs(u.start - t.start) <= frame).map((u) => u.start + u.duration));
    const entrances = sc.tweens
      .filter((t) => t.kind === "enter" && !t.split && t.props.opacity && t.props.opacity[0] === 0 && known.has(t.target))
      .map((t) => ({ target: t.target, start: sc.start + t.start, end: sc.start + endOf(t) }))
      .sort((a, b) => a.start - b.start);
    const firstByTarget = new Map<string, { start: number; end: number }>();
    for (const e of entrances) if (!firstByTarget.has(e.target)) firstByTarget.set(e.target, e);
    const list = [...firstByTarget.entries()];
    for (const [target, e] of list) {
      const bySec = Math.min(timeline.duration - 1 / timeline.fps, Math.round((e.end + 0.05) * 1000) / 1000);
      assertions.push({ kind: "appearsBy", selector: `[data-ct="${target}"]`, bySec });
    }
    for (let i = 1; i < list.length; i++) {
      const [a, ea] = list[i - 1];
      const [b, eb] = list[i];
      if (eb.start - ea.start >= 0.15) assertions.push({ kind: "before", a: `[data-ct="${a}"]`, b: `[data-ct="${b}"]` });
    }
  }
  return { duration: timeline.duration, assertions };
}

export { BUILD_DIR };
