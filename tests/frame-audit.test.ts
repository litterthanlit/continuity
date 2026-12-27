import type { BuildResult } from "../src/build/build.js";
import { analyzeEnergy } from "../src/cli/lib/energy.js";
import { expect, it } from "vitest";
import { auditFrames, FrameAudit } from "../src/cli/lib/frame-audit.js";
import { withBrowser } from "../src/cli/lib/browser.js";
import { reviewFrames } from "../src/cli/lib/review.js";

function copy(id: string, allow: string[] = []) {
  return { id, text: "Buy now", allow, complete: true, clipped: false, boxes: [{ l: 0, t: 0, r: 100, b: 40 }] };
}

it("reports both a two-frame flash and a dropout at exact output frames", () => {
  const audit = new FrameAudit(60);
  for (let n = 0; n < 120; n++) audit.add(n, [copy(n === 59 || n === 60 ? "b.flash" : "a.title")]);
  const alerts = audit.finish().filter(f => f.rule === "frame-flash");
  expect(alerts.map(f => f.element).sort()).toEqual(["a.title", "b.flash"]);
  expect(alerts.map(f => f.time)).toEqual([59 / 60, 59 / 60]);
  expect(reviewFrames([], 60, 120, [alerts[0].time!]).map(f => f.n)).toEqual([0, 58, 59, 60, 119]);
});

it("checks UI and cross-scene pairs independently of an explicit toast exemption", () => {
  const audit = new FrameAudit(30);
  audit.add(21, [copy("a.toast", ["a.window"]), copy("a.window"), copy("b.title")]);
  expect(audit.finish().filter(f => f.rule === "frame-overlap").map(f => [f.element, f.data?.other]))
    .toEqual([["a.toast", "b.title"], ["a.window", "b.title"]]);
});

it("excludes the wipe from complete hold time and avoids a clipping warning for the reveal", () => {
  for (const hold of [17, 18]) {
    const audit = new FrameAudit(30);
    for (let n = 0; n < 45; n++) {
      const complete = n >= 45 - hold;
      audit.add(n, [{ ...copy("a.title"), complete, clipped: !complete }]);
    }
    expect(audit.finish().map(f => f.rule)).toEqual(hold === 18 ? [] : ["frame-read-time"]);
  }
});

it.runIf(process.env.CT_SLOW === "1")("seeks real DOM ranges across batch boundaries, nested crops, UI and scene joins", async () => {
  await withBrowser(async browser => {
    const page = await browser.newPage();
    await page.setContent(`<style>body{font:24px monospace}div{position:absolute;left:0;top:0}</style>
      <section class="ct-scene" data-ct-scene="a">
        <div id="crop" style="overflow:hidden;width:400px;height:40px">
          <div style="overflow:hidden;width:400px"><span data-ct="a.url">sample.example</span></div>
        </div>
        <div data-ct="a.label" data-ct-ui style="top:70px">Label</div>
        <div data-ct="a.toast" data-ct-ui data-ct-allow-overlap="a.label" style="top:70px">Toast</div>
        <div data-ct="a.peer" data-ct-ui id="peer">Other</div>
        <div data-ct="a.wipe" id="wipe" style="top:210px">Reveal</div>
        <div data-ct="a.mask" id="mask" style="top:380px;clip-path:inset(0 100% 0 0)">Hidden</div>
      </section>
      <section class="ct-scene" data-ct-scene="b">
        <div data-ct="b.next" id="next">Next</div>
        <div data-ct="b.flash" id="flash" style="top:320px">Flash</div>
      </section>
      <script>window.__ct = { seek(t) {
        const n = Math.round(t * 30);
        crop.style.width = n === 23 || n === 24 ? "84px" : "400px";
        peer.style.top = n === 20 ? "70px" : "140px";
        next.style.top = n === 27 ? "70px" : "270px";
        flash.style.display = n === 23 || n === 24 ? "block" : "none";
        wipe.style.clipPath = n < 42 ? "inset(0 60% 0 0)" : "none";
        mask.style.width = n === 12 ? "113px" : "114px";
      }};</script>`);
    const alerts = await auditFrames(page, 30, 0.1, 1.8);
    const at = (rule: string, id: string) => alerts.find(f => f.rule === rule && f.element === id);
    expect(at("frame-clipped", "a.url")?.data?.frame).toBe(23);
    expect(at("frame-flash", "b.flash")?.data?.frame).toBe(23);
    expect(alerts.some(f => f.element === "a.mask")).toBe(false);
    expect(at("frame-read-time", "a.wipe")).toBeDefined();
    expect(at("frame-clipped", "a.wipe")).toBeUndefined();
    expect(alerts.filter(f => f.rule === "frame-overlap").map(f => [f.data?.other, f.data?.frame]))
      .toEqual([["a.peer", 20], ["a.peer", 20], ["b.next", 27], ["b.next", 27]]);
    expect(alerts.at(-1)?.data).toEqual({ first: 3, count: 51, fps: 30 });
  });
});

it("finds a two-frame deletion in otherwise continuous text", () => {
  const audit = new FrameAudit(24);
  for (let n = 0; n < 48; n++) audit.add(n, [{ ...copy("a.url"), text: n === 22 || n === 23 ? "site.co" : "site.com" }]);
  expect(audit.finish().find(f => f.rule === "frame-flash")?.data?.frame).toBe(22);
});

it("flags paired luminance spikes around a cut but leaves a single cut and sustained motion alone", () => {
  const build = { timeline: { scenes: [{ start: 0, tweens: [] }, { start: 0.1, tweens: [] }] } } as unknown as BuildResult;
  function flashes(values: number[]) {
    const points = values.map((value, i): [number, number] => [i / 30, value]);
    return analyzeEnergy({ fps: 30, baseline: 0, points }, build).findings.filter(f => f.rule === "motion-flash");
  }
  expect(flashes([0, 0, 0, 80, 77, 0, 0])[0].data?.frames).toBe(1);
  expect(flashes([0, 0, 0, 80, 1, 75, 0, 0])[0].data?.frames).toBe(2);
  expect(flashes([0, 0, 0, 80, 0, 0, 0])).toEqual([]);
  expect(flashes([0, 0, 0, 80, 79, 76, 0, 0, 0])).toEqual([]);
});
