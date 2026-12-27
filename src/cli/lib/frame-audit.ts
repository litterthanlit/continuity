import type { Page } from "puppeteer-core";
import { readTime, SETTLED_HOLD } from "../../motion/tokens.js";
import type { Finding } from "../../spec/findings.js";

interface Rect { l: number; t: number; r: number; b: number }
interface Copy {
  id: string;
  text: string;
  allow: string[];
  boxes: Rect[];
  complete: boolean;
  clipped: boolean;
}

// Serialized by Puppeteer. Keep browser helpers outside Node's module scope.
function measureBatch(first: number, end: number, fps: number) {
  const frames: Copy[][] = [];
  const range = document.createRange();
  const ctx = document.createElement("canvas").getContext("2d")!;
  const metrics = new Map<string, TextMetrics>();
  for (let n = first; n < end; n++) {
    window.__ct!.seek(n / fps, true);
    const copies = new Map<string, Copy>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const holder = node.parentElement;
      const text = node.textContent?.trim();
      if (!text || !holder || holder.closest("[data-layout-ignore],script,style")) continue;
      const owner = holder.closest("[data-ct]");
      const id = owner?.getAttribute("data-ct");
      if (!owner || !id || /\.(scene|camera|reveal|fx)$/.test(id)) continue;
      const scene = owner.closest(".ct-scene");
      if (scene && getComputedStyle(scene).visibility === "hidden") continue;
      let copy = copies.get(id);
      if (!copy) {
        const allow = (owner.getAttribute("data-ct-allow-overlap") ?? "").split(/\s+/);
        copy = { id, text: "", allow, boxes: [], complete: true, clipped: false };
        copies.set(id, copy);
      }
      copy.text += text;
      let opacity = 1;
      let l = 0, t = 0, r = innerWidth, b = innerHeight;
      for (let el: Element | null = holder; el; el = el.parentElement) {
        const css = getComputedStyle(el);
        opacity *= Number(css.opacity);
        if (css.visibility === "hidden" || css.display === "none" || opacity < 0.3) {
          opacity = 0;
          break;
        }
        // Chrome resolves rectangular wipe masks into inset() with px or % offsets.
        const inset = /^inset\(([^)]+)\)$/.exec(css.clipPath);
        const x = css.overflowX !== "visible", y = css.overflowY !== "visible";
        if (!x && !y && !inset) continue;
        const box = el.getBoundingClientRect();
        if (x) { l = Math.max(l, box.left); r = Math.min(r, box.right); }
        if (y) { t = Math.max(t, box.top); b = Math.min(b, box.bottom); }
        if (inset) {
          const values = inset[1].split(" round ")[0].split(/\s+/);
          const [top, right, bottom, left] = [0, 1, 2, 3].map(i => {
            const v = values[i] ?? values[i % 2] ?? values[0];
            // Convert the percentage first. (113 / 100) * 100 leaves a sliver of
            // a fully masked line, which can register as a flash while scaling.
            const value = parseFloat(v) || 0;
            return v.endsWith("%") ? (value / 100) * (i % 2 ? box.width : box.height) : value;
          });
          l = Math.max(l, box.left + left);
          r = Math.min(r, box.right - right);
          t = Math.max(t, box.top + top);
          b = Math.min(b, box.bottom - bottom);
        }
      }
      if (opacity < 0.85) copy.complete = false;
      if (!opacity) continue;
      range.selectNodeContents(node);
      const rects = range.getClientRects();
      if (!rects.length) copy.complete = false;
      // A Range includes unused ascender/descender space. Scale the ink offsets
      // to the transformed line before intersecting it with a moving mask.
      const style = getComputedStyle(holder);
      const font = [style.fontStyle, style.fontWeight, style.fontSize, style.fontFamily].join(" ");
      const key = font + "\n" + text;
      let m = metrics.get(key);
      if (!m) {
        ctx.font = font;
        m = ctx.measureText(text);
        metrics.set(key, m);
      }
      for (const rect of rects) {
        const height = m.fontBoundingBoxAscent + m.fontBoundingBoxDescent;
        const scale = height > 0 ? rect.height / height : 0;
        const top = rect.top + scale * (m.fontBoundingBoxAscent - m.actualBoundingBoxAscent);
        const bottom = rect.bottom - scale * (m.fontBoundingBoxDescent - m.actualBoundingBoxDescent);
        const visible = { l: Math.max(l, rect.left), t: Math.max(t, top), r: Math.min(r, rect.right), b: Math.min(b, bottom) };
        if (Math.max(l - rect.left, t - top, rect.right - r, bottom - b) > 2) {
          copy.clipped = true;
          copy.complete = false;
        }
        if (visible.r > visible.l && visible.b > visible.t) copy.boxes.push(visible);
      }
    }
    frames.push([...copies.values()]);
  }
  return frames;
}

function overlaps(a: Rect, b: Rect) {
  const width = Math.min(a.r, b.r) - Math.max(a.l, b.l);
  const height = Math.min(a.b, b.b) - Math.max(a.t, b.t);
  return width > 0 && height > 0 && width * height >= 0.12 * Math.min(
    (a.r - a.l) * (a.b - a.t), (b.r - b.l) * (b.b - b.t));
}

interface Sample { n: number; text: string; complete: boolean; clipped: boolean }

export class FrameAudit {
  private tracks = new Map<string, Sample[]>();
  private findings = new Map<string, Finding>();
  constructor(private fps: number) {}

  private warn(rule: string, id: string, n: number, message: string, other?: string) {
    const key = JSON.stringify([rule, ...[id, other ?? ""].sort()]);
    if (this.findings.has(key)) return;
    this.findings.set(key, {
      source: "probe", rule, severity: "warning", scene: id.split(".")[0], element: id,
      time: n / this.fps, data: { frame: n, other },
      message: `Frame #${n} · ${message}`,
      suggestion: "Inspect this frame and its neighbors in ct review. Check timing, masks and camera framing.",
    });
  }

  add(n: number, copies: Copy[]) {
    const visible = copies.filter(c => c.boxes.length && c.text.length);
    for (const [i, a] of visible.entries()) {
      for (const b of visible.slice(i + 1)) {
        if (a.allow.includes(b.id) || b.allow.includes(a.id)) continue;
        if (!a.boxes.some(x => b.boxes.some(y => overlaps(x, y)))) continue;
        this.warn("frame-overlap", a.id, n, `${a.id} overlaps ${b.id}`, b.id);
        a.complete = b.complete = false;
      }
    }
    for (const { id, text, complete, clipped } of visible) {
      if (!this.tracks.has(id)) this.tracks.set(id, []);
      this.tracks.get(id)!.push({ n, text, complete, clipped });
    }
  }

  finish() {
    for (const [id, samples] of this.tracks) {
      const first = samples[0], last = samples.at(-1)!;
      const full = samples.filter(s => s.complete);
      // A wipe may naturally clip the entrance and exit. A crop inside a hold is suspect.
      const crop = samples.find(s => s.clipped && (!full.length || (s.n > full[0].n && s.n < full.at(-1)!.n)));
      if (crop) this.warn("frame-clipped", id, crop.n, `"${crop.text.slice(0, 60)}" is cropped during the shot`);
      let start = first.n, run = 0, longest = 0, chars = 0;
      for (const [i, s] of samples.entries()) {
        const prev = samples[i - 1];
        const gap = prev ? s.n - prev.n - 1 : 0;
        if (gap) {
          if (gap <= 2) this.warn("frame-flash", id, prev.n + 1, `${id} disappears for ${gap} frame(s)`);
          if (prev.n - start < 2) this.warn("frame-flash", id, start, `${id} appears for only ${prev.n - start + 1} frame(s)`);
          start = s.n;
        }
        // Brief deletion or replacement without the node itself disappearing.
        if (prev && !gap && s.text !== prev.text) {
          const restored = samples.slice(i + 1, i + 3).find(next => next.text === prev.text && next.n <= s.n + 2);
          if (restored) this.warn("frame-flash", id, s.n, `${id} changes text for only ${restored.n - s.n} frame(s)`);
        }
        if (gap || s.text !== prev?.text) run = 0;
        run = s.complete ? run + 1 : 0;
        longest = Math.max(longest, run);
        chars = Math.max(chars, s.text.length);
      }
      if (last.n - start < 2) this.warn("frame-flash", id, start, `${id} appears for only ${last.n - start + 1} frame(s)`);
      if (chars < 2) continue;
      const duration = samples.length / this.fps, hold = longest / this.fps;
      if (duration < readTime(chars) || hold < SETTLED_HOLD) {
        this.warn("frame-read-time", id, full[0]?.n ?? first.n,
          `${id} visible ${duration.toFixed(2)}s, longest complete hold ${hold.toFixed(2)}s (need ${readTime(chars).toFixed(2)}s and ${SETTLED_HOLD}s)`);
      }
    }
    return [...this.findings.values()];
  }
}

export async function auditFrames(page: Page, fps: number, start: number, end: number) {
  const audit = new FrameAudit(fps);
  const first = Math.ceil(start * fps - 1e-6);
  const stop = Math.ceil(end * fps - 1e-6);
  for (let n = first; n < stop; n += 24) {
    const batch = await page.evaluate(measureBatch, n, Math.min(n + 24, stop), fps);
    batch.forEach((copies, i) => audit.add(n + i, copies));
  }
  const findings = audit.finish();
  findings.push({ source: "probe", rule: "frame-coverage", severity: "info",
    message: `Checked text geometry on ${stop - first} frames at ${fps} fps`, data: { first, count: stop - first, fps } });
  return findings;
}
