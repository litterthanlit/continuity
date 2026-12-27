import { inspectCampaign } from "./campaign.js";
import { auditFrames } from "./frame-audit.js";
import type { BuildResult } from "../../build/build.js";
import type { Finding } from "../../spec/findings.js";
import { fonts, hasTabularFigures, symbolFonts } from "../../themes/fonts.js";
import { serveDir, withBrowser } from "./browser.js";
import { fieldContrast } from "./field-contrast.js";
import { fieldTimes, keyTimes } from "./times.js";

interface Measured {
  allow: string[];
  id: string;
  /** inside a UI-kit mockup */
  ui: boolean;
  /** px of text cut off by the nearest clipping ancestor */
  clip: number;
  /** data-ct ids of DOM ancestors */
  anc: string[];
  scene: string;
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fontPx: number;
  opacity: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Page-side measurement, shipped as plain JS (not a serialized TS function:
 * the TS loader would wrap named helpers in an `__name()` the page lacks).
 */
const MEASURE_SCRIPT = `
window.__ctMeasure = function (time, neutral) {
  window.__ct.seek(time, true);
  // neutral: measure the composed layout with camera moves removed (safe areas
  // are a composition rule; a slow push-in legitimately drifts edges outward)
  var cams = [];
  if (neutral) document.querySelectorAll(".ct-camera").forEach(function (c) {
    cams.push([c, c.style.transform]);
    c.style.transform = "none";
  });
  function visibleOpacity(el) {
    var o = 1;
    for (var n = el; n && n !== document.body; n = n.parentElement) {
      var cs = getComputedStyle(n);
      if (cs.visibility === "hidden" || cs.display === "none") return 0;
      o *= Number(cs.opacity);
    }
    return o;
  }
  var out = [];
  document.querySelectorAll("[data-ct]").forEach(function (el) {
    if (el.closest("[data-layout-ignore]")) return;
    var id = el.getAttribute("data-ct");
    if (/\\.(scene|camera|reveal|fx)$/.test(id)) return;
    var own = el.textContent || "";
    el.querySelectorAll("[data-ct]").forEach(function (c) { own = own.replace(c.textContent || "", ""); });
    if (own.replace(/\\s/g, "").length < 2) return;
    var r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return;
    var opacity = visibleOpacity(el);
    if (opacity < 0.05) return;
    var scale = el.offsetWidth ? r.width / el.offsetWidth : 1;
    // Effective size of the text this element itself holds (not of its box).
    var fontPx = Infinity;
    var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (var tn = walker.nextNode(); tn; tn = walker.nextNode()) {
      if (!tn.textContent || !tn.textContent.trim()) continue;
      var holder = tn.parentElement;
      // text owned by a nested animated element is measured on that element
      if (!holder || holder.closest("[data-ct]") !== el) continue;
      if (holder.closest("[data-layout-ignore]")) continue;
      fontPx = Math.min(fontPx, parseFloat(getComputedStyle(holder).fontSize) * scale);
    }
    if (!isFinite(fontPx)) return;
    // Text cut off by a clipping ancestor (window, card, mask) — ignoring our
    // own reveal masks and the scene/camera/stage wrappers.
    var clip = 0;
    // Measure the glyphs themselves (a Range), not the element box: a block
    // paragraph can be exactly as wide as its clipping parent while its text
    // runs past both.
    var range = document.createRange();
    range.selectNodeContents(el);
    var tr = range.getBoundingClientRect();
    if (tr.width < 1) tr = r;
    for (var q = el; q && q !== document.body; q = q.parentElement) {
      if (q.classList.contains("ct-scene") || q.classList.contains("ct-camera") || q.classList.contains("ct-stage")) break;
      // Our own reveal masks (split parts, a Cycle's slot) clip on purpose: glyphs wholly outside
      // one are not on screen yet (a word waiting below the slot), glyphs partly inside are revealing.
      if (q.classList.contains("ct-m") || q.classList.contains("ct-l") || q.classList.contains("ct-li") || q.classList.contains("ct-slot")) {
        if (q === el) continue;
        var mk = q.getBoundingClientRect();
        if (tr.left >= mk.right || tr.right <= mk.left || tr.top >= mk.bottom || tr.bottom <= mk.top) return;
        continue;
      }
      var qs = getComputedStyle(q);
      if (qs.overflowX !== "visible" || qs.overflowY !== "visible" || qs.clipPath !== "none") {
        var b = q.getBoundingClientRect();
        clip = Math.max(clip, b.left - tr.left, tr.right - b.right, b.top - tr.top, tr.bottom - b.bottom);
        break;
      }
    }
    var anc = [];
    for (var p = el.parentElement; p; p = p.parentElement) {
      var pid = p.getAttribute && p.getAttribute("data-ct");
      if (pid) anc.push(pid);
    }
    out.push({
      // (camera transforms restored below)
      clip: clip,
      allow: (el.getAttribute("data-ct-allow-overlap") || "").split(/\\s+/),
      anc: anc,
      id: id,
      scene: id.slice(0, id.indexOf(".")),
      text: (el.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 60),
      x: r.left, y: r.top, w: r.width, h: r.height,
      fontPx: fontPx,
      ui: Boolean(el.closest("[data-ct-ui]")),
      opacity: opacity
    });
  });
  cams.forEach(function (p) { p[0].style.transform = p[1]; });
  return out;
};
// Device frames (Window, Browser, Phone: they carry data-ct-screen), camera moves removed.
window.__ctFrames = function (time) {
  window.__ct.seek(time, true);
  var cams = [];
  document.querySelectorAll(".ct-camera").forEach(function (c) { cams.push([c, c.style.transform]); c.style.transform = "none"; });
  var out = [];
  document.querySelectorAll("[data-ct-screen]").forEach(function (el) {
    var r = el.getBoundingClientRect();
    var o = 1;
    for (var n = el; n && n !== document.body; n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
    var id = el.getAttribute("data-ct");
    if (id && o >= 0.5 && r.width > 1) out.push({ id: id, scene: id.slice(0, id.indexOf(".")), x: r.left, y: r.top, w: r.width, h: r.height });
  });
  cams.forEach(function (p) { p[0].style.transform = p[1]; });
  return out;
};
`;

/** What every vendored family can actually draw: weight ranges, italics, widths, tabular figures. */
const FACE_TABLE = Object.fromEntries(
  [...Object.values(fonts), ...symbolFonts].map((f) => [
    f.family,
    {
      tabular: hasTabularFigures(f),
      faces: f.faces.map((face) => {
        const [lo, hi] = face.weight.split(" ").map(Number);
        const s = face.stretch ? face.stretch.split(" ").map(parseFloat) : [100, 100];
        return { lo, hi: hi ?? lo, italic: face.style === "italic", s0: s[0], s1: s[1] ?? s[0] };
      }),
    },
  ]),
);

interface FaceIssue {
  id: string;
  family: string;
  weight: number;
  italic: boolean;
  stretch: number;
  synth: boolean;
  text: string;
  have: string;
}

/**
 * Page-side font capability check: every text-holding element asks its first
 * family for a weight/style/width the vendored files can draw. Anything else
 * renders faux (synthesis on) or silently as the nearest face (v2 kits turn
 * synthesis off). Counters must sit in tabular or monospace figures.
 */
const FACE_SCRIPT = `
window.__ctFaces = function (table, counters) {
  var issues = [];
  var seen = {};
  function famOf(cs) { return cs.fontFamily.split(",")[0].trim().replace(/^["']|["']$/g, ""); }
  document.querySelectorAll(".ct-scene *").forEach(function (el) {
    var own = false;
    for (var c = el.firstChild; c; c = c.nextSibling) if (c.nodeType === 3 && c.textContent.trim()) { own = true; break; }
    if (!own || el.closest("[data-layout-ignore]")) return;
    var cs = getComputedStyle(el);
    var fam = famOf(cs);
    var t = table[fam];
    if (!t) return;
    var w = parseFloat(cs.fontWeight) || 400;
    var it = cs.fontStyle !== "normal";
    var st = parseFloat(cs.fontStretch) || 100;
    var ok = t.faces.some(function (f) { return f.italic === it && w >= f.lo && w <= f.hi && st >= f.s0 - 0.01 && st <= f.s1 + 0.01; });
    if (ok) return;
    var key = fam + "|" + w + "|" + it + "|" + st;
    if (seen[key]) return;
    seen[key] = 1;
    var holder = el.closest("[data-ct]");
    var have = t.faces.map(function (f) { return (f.lo === f.hi ? f.lo : f.lo + "–" + f.hi) + (f.italic ? " italic" : "") + (f.s0 !== 100 || f.s1 !== 100 ? " w" + f.s0 + "–" + f.s1 + "%" : ""); });
    issues.push({ id: holder ? holder.getAttribute("data-ct") : "", family: fam, weight: w, italic: it, stretch: st,
      synth: cs.fontSynthesisWeight !== "none", text: el.textContent.replace(/\s+/g, " ").trim().slice(0, 40), have: have.join(", ") });
  });
  var proportional = [];
  counters.forEach(function (id) {
    var el = document.querySelector('[data-ct="' + id + '"]');
    if (!el) return;
    var fam = famOf(getComputedStyle(el));
    if (table[fam] && !table[fam].tabular) proportional.push({ id: id, family: fam });
  });
  return { issues: issues, proportional: proportional };
};
`;

/** Mid-points of entrances/exits: where text collides while moving. */
function midMotionTimes(build: BuildResult, max = 48): number[] {
  const set = new Set<number>();
  for (const sc of build.timeline!.scenes) {
    for (const t of sc.tweens) {
      if (t.kind !== "enter" && t.kind !== "exit" && t.kind !== "move") continue;
      set.add(Math.round((sc.start + t.start + t.duration * 0.5) * 1000) / 1000);
    }
  }
  let list = [...set].filter((t) => t < build.timeline!.duration).sort((a, b) => a - b);
  if (list.length > max) {
    const step = list.length / max;
    list = Array.from({ length: max }, (_, i) => list[Math.floor(i * step)]);
  }
  return list;
}

/**
 * Continuity probe: complements `hyperframes check` with design rules that
 * need our timeline semantics — safe areas at settled frames, minimum
 * effective type size, text-on-text collisions mid-motion, font loading.
 */
export async function probeProject(build: BuildResult, opts: { scene?: string; deep?: boolean } = {}): Promise<Finding[]> {
  if (!build.timeline || !build.storyboard) return [];
  const { width, height } = build.timeline;
  const { fps, duration } = build.timeline;
  const portrait = height > width;
  const findings: Finding[] = [];
  const win = opts.scene ? build.timeline.scenes.find((s) => s.scene === opts.scene) : undefined;
  const inWin = (t: number) => !win || (t >= win.start && t <= win.start + win.duration);
  const settled = keyTimes(build).filter((k) => inWin(k.t));
  const moving = opts.deep ? [] : midMotionTimes(build).filter(inWin);
  const srv = await serveDir(build.dir);
  try {
    await withBrowser(async (browser) => {
      const page = await browser.newPage();
      await page.setViewport({ width, height, deviceScaleFactor: 1 });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(String((e as Error).message ?? e)));
      // Not networkidle0: a long soundtrack's preload keeps the network busy past the timeout. The
      // probe needs no audio; `load` waits for images and __ct.ready for the fonts.
      await page.goto(srv.url + "index.html", { waitUntil: "load", timeout: 30_000 });
      await page.waitForFunction(() => Boolean((window as unknown as { __ct?: unknown }).__ct), { timeout: 15_000 });
      await page.evaluate(() => (window as unknown as { __ct: { ready: Promise<void> } }).__ct.ready);
      findings.push(...await inspectCampaign(page, build, opts.scene));

      for (const e of errors) findings.push({ source: "probe", rule: "runtime-error", severity: "error", message: e });

      const fontIssues = await page.evaluate(() => {
        const fams = new Set<string>();
        document.querySelectorAll<HTMLElement>("[data-ct]").forEach((el) => {
          const f = getComputedStyle(el).fontFamily.split(",")[0].trim().replace(/^["']|["']$/g, "");
          if (f) fams.add(f);
        });
        return [...fams].filter((f) => !document.fonts.check(`16px "${f}"`));
      });
      for (const f of fontIssues) {
        findings.push({ source: "probe", rule: "font-not-loaded", severity: "error", message: `font "${f}" is used but not loaded — text will render in a fallback face`, suggestion: "use a theme font family (font-display/font-sans/font-mono)" });
      }

      // draw animates stroke-dashoffset from 1 to 0. A plain path can
      // accept that style and still show the entire stroke on every frame.
      const strokes = [...new Set(build.timeline!.scenes
        .filter(s => !win || s.scene === win.scene)
        .flatMap(s => s.tweens.filter(t => t.props.draw).map(t => t.target)))];
      if (strokes.length) {
        const issues = await page.evaluate((ids: string[]) => {
          const out: { id: string; reason: string }[] = [];
          for (const el of document.querySelectorAll<SVGGeometryElement>("[data-ct]")) {
            const id = el.getAttribute("data-ct")!;
            if (!ids.includes(id) || !(el instanceof SVGGeometryElement)) continue;
            const style = getComputedStyle(el);
            // Odd lists repeat once, so every value in them also serves as a gap.
            const dashes = style.strokeDasharray.split(/[,\s]+/);
            const hasGap = dashes.some((d, i) => (dashes.length % 2 || i % 2) && parseFloat(d) > 0);
            if (style.stroke === "none" || parseFloat(style.strokeWidth) === 0 || parseFloat(style.strokeOpacity) === 0)
              out.push({ id, reason: "has no visible stroke" });
            else if (!hasGap)
              out.push({ id, reason: "has no gaps in its dash pattern, so changing the dash offset has no effect" });
            else if (el.pathLength.baseVal !== 1)
              out.push({ id, reason: "does not scale its path length to the 0–1 reveal" });
          }
          return out;
        }, strokes);
        for (const { id, reason } of issues) findings.push({
          source: "probe", rule: "draw-stroke", severity: "warning", scene: id.split(".")[0], element: id,
          message: `draw target "${id}" ${reason}`,
          suggestion: 'Use <Path> or a visible SVG stroke with pathLength="1" and stroke-dasharray="1".',
        });
      }

      await page.evaluate(FACE_SCRIPT);
      const counters = [...new Set(build.timeline!.scenes.flatMap((s) => s.tweens.filter((t) => t.props.counter).map((t) => t.target)))].filter(
        (id) => !win || id.startsWith(`${win.scene}.`),
      );
      const faces = await page.evaluate(
        (table: typeof FACE_TABLE, ids: string[]) =>
          (window as unknown as { __ctFaces: (t: typeof FACE_TABLE, c: string[]) => { issues: FaceIssue[]; proportional: Array<{ id: string; family: string }> } }).__ctFaces(table, ids),
        FACE_TABLE,
        counters,
      );
      for (const f of faces.issues) {
        if (win && f.id && !f.id.startsWith(`${win.scene}.`)) continue;
        const want = `${f.weight}${f.italic ? " italic" : ""}${f.stretch !== 100 ? ` at ${f.stretch}% width` : ""}`;
        findings.push({
          source: "probe",
          rule: "font-face-missing",
          severity: f.synth ? "info" : "warning",
          ...(f.id ? { scene: f.id.slice(0, f.id.indexOf(".")), element: f.id } : {}),
          message: `"${f.text}" asks ${f.family} for ${want}, which it doesn't ship (has ${f.have}) — ${f.synth ? "the browser fakes it" : "it renders as the nearest face"}`,
          suggestion: "use a weight/style the family ships, or a role whose family has it (font-sans/font-display)",
        });
      }
      for (const c of faces.proportional) {
        findings.push({
          source: "probe",
          rule: "counter-proportional",
          severity: "warning",
          scene: c.id.slice(0, c.id.indexOf(".")),
          element: c.id,
          message: `counter "${c.id}" is set in ${c.family}, which has no tabular figures — its width jitters as it counts`,
          suggestion: "set it in font-mono or a sans with tnum, or use <Stat> (the kit's figures role)",
        });
      }

      // Zooms, with measured moves resolved: the most the scale changes in one frame at the move's
      // steepest. Past ~28% a frame (0.25 in log) the eye sees a lunge, not a camera.
      const zooms = (await page.evaluate(
        (fps: number) => {
          const ct = (window as unknown as { __ct: { compiled: Map<string, { channels: Map<string, Map<string, Array<{ start: number; end: number; from: number; to: number; ease: (p: number) => number }>>> }> } }).__ct;
          const out: Array<{ key: string; start: number; dur: number; ratio: number; perFrame: number }> = [];
          ct.compiled.forEach((c) =>
            c.channels.forEach((byProp, key) => {
              if (!key.endsWith(".camera")) return;
              for (const seg of byProp.get("scale") ?? []) {
                const dur = seg.end - seg.start;
                if (!(dur > 0 && seg.from > 0 && seg.to > 0)) continue;
                const span = Math.abs(Math.log(seg.to / seg.from));
                if (span < 0.05) continue;
                let slope = 0;
                for (let i = 0; i < 120; i++) slope = Math.max(slope, Math.abs(seg.ease((i + 1) / 120) - seg.ease(i / 120)) * 120);
                out.push({ key, start: seg.start, dur, ratio: seg.to / seg.from, perFrame: (span * slope) / (dur * fps) });
              }
            }),
          );
          return out;
        },
        build.timeline!.fps,
      )) as Array<{ key: string; start: number; dur: number; ratio: number; perFrame: number }>;
      const ZOOM_LUNGE = 0.25;
      for (const z of zooms) {
        if (z.perFrame <= ZOOM_LUNGE) continue;
        const scene = z.key.slice(0, z.key.indexOf("."));
        const sc = build.timeline!.scenes.find((x) => x.scene === scene);
        findings.push({
          source: "probe",
          rule: "zoom-lunge",
          severity: "warning",
          scene,
          element: z.key,
          time: r2((sc?.start ?? 0) + z.start),
          message: `the camera zooms ${z.ratio >= 1 ? "in" : "out"} ×${r2(z.ratio >= 1 ? z.ratio : 1 / z.ratio)} in ${r2(z.dur)}s: at its steepest the frame scales ×${r2(Math.exp(z.perFrame))} in one frame`,
          suggestion: `give it ${r2((z.dur * z.perFrame) / ZOOM_LUNGE)}s or more, or a gentler ease (inOut, not steep), or zoom less (a smaller fill)`,
        });
      }

      await page.evaluate(MEASURE_SCRIPT);
      if (opts.deep) findings.push(...await auditFrames(page, fps, win?.start ?? 0, win ? win.start + win.duration : duration));
      const measure = (t: number, neutral = false): Promise<Measured[]> =>
        page.evaluate(
          (time: number, n: boolean) => (window as unknown as { __ctMeasure: (t: number, n: boolean) => Measured[] }).__ctMeasure(time, n),
          t,
          neutral,
        );

      // Settled frames: safe area + type size.
      const safe = portrait
        ? { l: 0.06, r: 0.12, t: 0.1, b: 0.18, name: "social feed safe zone (UI overlays: top 10%, bottom 18%, right 12%)" }
        : { l: 0.05, r: 0.05, t: 0.05, b: 0.05, name: "title-safe area (inner 90%)" };
      const minWarn = portrait ? 34 : 26;
      const minErr = portrait ? 26 : 20;
      const seenSafe = new Set<string>();
      const seenSize = new Set<string>();
      const seenClip = new Set<string>();
      const action = { l: 0.035, r: 0.035, t: 0.035, b: 0.035 };
      const seenAction = new Set<string>();
      const seenFrame = new Set<string>();
      for (const k of settled) {
        // A device frame either sits inside the title-safe area or bleeds off the frame on purpose
        // (a fifth of it or more): one that just grazes the edge reads as a layout mistake.
        const frames = await page.evaluate((time: number) => (window as unknown as { __ctFrames: (t: number) => Array<{ id: string; scene: string; x: number; y: number; w: number; h: number }> }).__ctFrames(time), k.t);
        for (const f of frames) {
          if (f.scene !== k.scene || seenFrame.has(f.id)) continue;
          const past = [
            ["left", safe.l * width - f.x, -f.x, f.w],
            ["right", f.x + f.w - (1 - safe.r) * width, f.x + f.w - width, f.w],
            ["top", safe.t * height - f.y, -f.y, f.h],
            ["bottom", f.y + f.h - (1 - safe.b) * height, f.y + f.h - height, f.h],
          ] as const;
          const grazed = past.filter(([, overSafe, offFrame, size]) => overSafe > 1 && offFrame < 0.2 * size);
          if (!grazed.length) continue;
          seenFrame.add(f.id);
          findings.push({
            source: "probe",
            rule: "frame-edge",
            severity: "warning",
            scene: f.scene,
            element: f.id,
            time: k.t,
            bbox: { x: r2(f.x), y: r2(f.y), width: r2(f.w), height: r2(f.h) },
            message: `${f.id.slice(f.id.indexOf(".") + 1)} runs past the ${safe.name} on the ${grazed.map(([side]) => side).join("/")} without bleeding off the frame`,
            suggestion: "make it smaller so it sits inside the safe area, or bleed it off the frame by a fifth or more",
          });
        }
        // Camera drift: even with the camera, copy must stay inside action-safe (landscape).
        if (!portrait) {
          for (const m of await measure(k.t)) {
            if (m.opacity < 0.5 || m.scene !== k.scene || seenAction.has(m.id)) continue;
            if (m.x < action.l * width - 1 || m.x + m.w > (1 - action.r) * width + 1 || m.y < action.t * height - 1 || m.y + m.h > (1 - action.b) * height + 1) {
              seenAction.add(m.id);
              findings.push({
                source: "probe",
                rule: "camera-safe",
                severity: "warning",
                scene: m.scene,
                element: m.id,
                time: k.t,
                message: `"${m.text}" is pushed past the action-safe edge by the camera move`,
                suggestion: "use a gentler camera scale, or move the content inward",
              });
            }
          }
        }
        // Composition: measured with camera moves removed.
        for (const m of await measure(k.t, true)) {
          if (m.opacity < 0.5 || m.scene !== k.scene) continue;
          const outL = m.x < safe.l * width - 1;
          const outR = m.x + m.w > (1 - safe.r) * width + 1;
          const outT = m.y < safe.t * height - 1;
          const outB = m.y + m.h > (1 - safe.b) * height + 1;
          if ((outL || outR || outT || outB) && !seenSafe.has(m.id)) {
            seenSafe.add(m.id);
            const sides = [outL && "left", outR && "right", outT && "top", outB && "bottom"].filter(Boolean).join("/");
            findings.push({
              source: "probe",
              rule: "safe-area",
              severity: portrait ? "warning" : "error",
              scene: m.scene,
              element: m.id,
              time: k.t,
              bbox: { x: r2(m.x), y: r2(m.y), width: r2(m.w), height: r2(m.h) },
              message: `"${m.text}" sits outside the ${safe.name} on the ${sides}`,
              suggestion: portrait ? "wrap content in <Safe zone=\"social\">" : "wrap content in <Safe> (title-safe) or pull it inward",
            });
          }
          if (m.clip > 2 && !seenClip.has(m.id)) {
            seenClip.add(m.id);
            findings.push({
              source: "probe",
              rule: "text-clipped",
              severity: "error",
              scene: m.scene,
              element: m.id,
              time: k.t,
              bbox: { x: r2(m.x), y: r2(m.y), width: r2(m.w), height: r2(m.h) },
              message: `"${m.text}" is cut off by its container (${Math.round(m.clip)}px hidden)`,
              suggestion: "shorten the text, widen the container, or reduce the size — never let copy run under an edge",
            });
          }
          if (m.fontPx < minWarn - 0.5 && !seenSize.has(m.id)) {
            seenSize.add(m.id);
            findings.push({
              source: "probe",
              rule: "type-too-small",
              severity: m.fontPx < minErr ? "error" : "warning",
              scene: m.scene,
              element: m.id,
              time: k.t,
              message: `"${m.text}" renders at ${r2(m.fontPx)}px — below the ${minWarn}px legibility floor for ${portrait ? "9:16 feeds" : "1080p"}`,
              suggestion: `use text-caption (30px) or larger${portrait ? "; mobile viewers need ≥ 34px" : ""}`,
            });
          }
        }
      }

      // Mid-motion: text-on-text collisions within a scene.
      const seenPair = new Set<string>();
      for (const t of moving) {
        const ms = (await measure(t)).filter((m) => m.opacity >= 0.3);
        for (let i = 0; i < ms.length; i++) {
          for (let j = i + 1; j < ms.length; j++) {
            const a = ms[i];
            const b = ms[j];
            if (a.scene !== b.scene || a.allow.includes(b.id) || b.allow.includes(a.id)) continue;
            // UI layered over UI (a toast over a window) is composition, not a collision.
            if (a.ui && b.ui) continue;
            const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
            const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
            const inter = ix * iy;
            const smaller = Math.min(a.w * a.h, b.w * b.h);
            if (smaller <= 0 || inter / smaller < 0.12) continue;
            // nested (e.g. an accent span inside its headline) is not a collision
            if (a.anc.includes(b.id) || b.anc.includes(a.id)) continue;
            const key = [a.id, b.id].sort().join("|");
            if (seenPair.has(key)) continue;
            seenPair.add(key);
            findings.push({
              source: "probe",
              rule: "collide-in-motion",
              severity: "warning",
              scene: a.scene,
              element: a.id,
              time: t,
              message: `"${a.text}" and "${b.text}" overlap ${Math.round((inter / smaller) * 100)}% while moving`,
              suggestion: "offset their timing (exit before the next enters), or move along non-crossing paths",
              data: { other: b.id },
            });
          }
        }
      }
      // Sample moving fields and local footage throughout their actual windows.
      findings.push(...(await fieldContrast(page, build, fieldTimes(build).filter(inWin))));
      await page.close();
    });
  } finally {
    await srv.close();
  }
  return findings;
}
