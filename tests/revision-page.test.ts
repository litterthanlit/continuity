import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";
import { revisionPage } from "../src/cli/lib/revision-page.js";

const clip = "data:video/mp4;base64,YWJj";
const example = {
  title: "Test </title><script>1</script>", aspect: "16:9", fps: 24, frames: 96, baseline: clip, candidate: clip,
  ranges: [
    { kind: "picture" as const, scene: "start", before: 0, after: 0, count: 24 },
    { kind: "copy" as const, scene: "end", before: 48, after: 60, count: 48 },
  ],
  changes: [
    { scene: "start", before: 0, after: 0, framesBefore: 48, framesAfter: 60, dependencies: ["private dependency"] },
    { scene: "end", before: 48, after: 60, framesBefore: 48, framesAfter: 36, dependencies: [], copyKeys: ["private key"] },
  ],
  checks: [
    { kind: "picture" as const, scene: "start", ok: false, detail: "Deviation > 1% at frame 9 <img>", firstMismatch: 9 },
    { kind: "copy" as const, scene: "end", ok: true, detail: "Copy matches.", reason: "private reason" },
  ],
  note: "private note",
};

it("labels failed frames and projects only escaped public and technical fields", () => {
  const html = revisionPage(example);
  expect(html).toContain("Revision review · Proposal");
  expect(revisionPage({ ...example, hasPin: true })).toContain("Revision review · Owner pin applied");
  expect(html).toContain("Test &lt;/title&gt;&lt;script&gt;1&lt;/script&gt;");
  expect(html).toContain("Deviation &gt; 1% at frame 9 &lt;img&gt;");
  expect(html).toContain("Inspect frame 9");
  expect(html).toContain("−0.5s");
  expect(html).toContain("Before 2s");
  expect(html).toContain("After 2.5s");
  expect(html).not.toContain("private");
  expect(html).toContain("default-src 'none'");
  expect(html).toContain("script-src 'sha256-");
  expect(html).toContain("SIL Open Font License");
  expect(revisionPage({ ...example, checks: [] })).toContain("Unchecked");
  expect(revisionPage({ ...example, changes: [], ranges: example.ranges.slice(0, 1), checks: example.checks.slice(0, 1) }))
    .toContain("No planned timing or copy edits.");
});

it("refuses remote sources, invalid technical attributes and unrelated evidence", () => {
  for (const patch of [
    { baseline: "https://example.test/clip.mp4" },
    { candidate: clip + '" onload="bad()' },
    { aspect: "16:9\" onclick=\"bad()" },
    { checks: [...example.checks].reverse() },
    { fps: 0 }, { frames: 60 },
  ]) expect(() => revisionPage({ ...example, ...patch })).toThrow();
});

it.runIf(process.env.CT_SLOW === "1")("keeps the films on one clock through playback, audio changes, swaps and inspection", async () => {
  const { withBrowser } = await import("../src/cli/lib/browser.js");
  await withBrowser(async browser => {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(String(e)));
    page.on("request", r => { if (!r.url().startsWith("data:")) errors.push(r.url().slice(0, 60)); });
    const h264 = await page.evaluate(() => document.createElement("video").canPlayType('video/mp4; codecs="avc1.42E01E"'));
    const codec = h264 ? ["-c:v", "libx264", "-bf", "0"] : ["-c:v", "libvpx-vp9", "-lag-in-frames", "0"];
    const bytes = execFileSync(process.env.HYPERFRAMES_FFMPEG_PATH || "ffmpeg", [
      "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=160x90:r=24:d=4", "-threads", "1",
      ...codec, "-movflags", "frag_keyframe+empty_moov", "-f", "mp4", "pipe:1",
    ]);
    const media = "data:video/mp4;base64," + bytes.toString("base64");
    await page.setViewport({ width: 1200, height: 800 });
    await page.setContent(revisionPage({ ...example, baseline: media, candidate: media }));
    await page.waitForSelector("#play:enabled", { timeout: 5000 });
    const muted = () => page.$$eval("video", vs => vs.map(v => v.muted));
    const at = (n: number) => page.waitForFunction(frame => [...document.querySelectorAll("video")]
      .every(v => v.paused && !v.seeking && Math.floor(v.currentTime * 24) === frame), { timeout: 5000 }, n);
    expect(await muted()).toEqual([true, true]);
    await page.click("#play");
    await page.waitForFunction(() => [...document.querySelectorAll("video")].every(v => !v.paused && v.currentTime > 0.1));
    await page.click("figure.before .listen");
    expect(await muted()).toEqual([false, true]);
    await page.click("figure.after .listen");
    expect(await muted()).toEqual([true, false]);
    await page.click(".views button:nth-child(2)");
    expect(await page.$("figure.after[hidden]")).toBeTruthy();
    expect(await muted()).toEqual([false, true]);
    await page.click("#swap");
    expect(await page.$$eval("video", v => v[0].getBoundingClientRect().left > v[1].getBoundingClientRect().left)).toBe(true);
    await page.click('[data-frame="9"]');
    await at(9);
    await page.click("#next");
    await at(10);
    await page.click("#prev");
    await at(9);
    await page.focus("input");
    await page.keyboard.press("Home");
    await at(0);
    await page.click('[data-frame="60"]');
    await at(60);
    await page.click("#play");
    await at(95);
    await page.click("#play");
    await page.waitForFunction(() => [...document.querySelectorAll("video")].every(v => !v.paused && v.currentTime < 2));
    await page.setViewport({ width: 320, height: 640 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    expect(errors).toEqual([]);
  });
});
