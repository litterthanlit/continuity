import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";
import { conceptPage } from "../src/cli/lib/concept-page.js";
import type { ConceptSet } from "../src/spec/concepts.js";

const digest = "a".repeat(64);
const set: ConceptSet = {
  version: 1, title: 'Desk & "<script>bad()</script>"', benefit: "Find the right height.", proof: "A measured demo.",
  audience: "Designers", cta: "Adjust your desk", budget: "One shoot", aspect: "16:9", duration: 20,
  routes: ["Hands", "Shadow", "Sketch"].map(title => ({
    id: title.toLowerCase(), title, premise: title + " lead the eye.", opening: title + " in silhouette",
    mechanism: title + " move as the desk rises.", action: "Set a height.", turn: title + " reach the line.",
    payoff: "A precise match.", feeling: "Satisfaction", visualRule: "One axis", rhythm: "Steady",
    sound: "A click", cost: "One camera", risk: "Missing the stop", profile: "material",
    clip: "private-" + title.toLowerCase() + ".mp4", posterAt: 1,
  })),
};
const media = (video = "YWJj", poster = "ZGVm") =>
  set.routes.map(() => ({ video: "data:video/mp4;base64," + video, poster: "data:image/jpeg;base64," + poster }));

it("keeps author copy literal, only embeds public fields and refuses external or malformed media", () => {
  const extra = "internal-only-rationale";
  const html = conceptPage({ ...set, routes: set.routes.map(r => ({ ...r, judgment: extra })) }, digest, media());
  expect(html).toContain("default-src 'none'");
  expect(html).toContain("SIL Open Font License");
  expect(html).toContain("script-src 'sha256-");
  expect(html).toContain("Desk &amp; &quot;&lt;script&gt;bad()&lt;/script&gt;&quot;");
  expect(html).not.toContain("<script>bad()");
  expect(html).not.toContain(extra);
  expect(html).not.toContain(set.routes[0].profile);
  for (const route of set.routes) {
    expect(html).not.toContain(route.clip);
    expect(html).toContain(route.risk);
    expect(html).toContain(route.opening);
  }
  expect(() => conceptPage(set, digest, media('YWJj" onerror="bad()'))).toThrow(/embedded/);
  const remote = media();
  remote[0].poster = "https://example.test/preview.jpg";
  expect(() => conceptPage(set, digest, remote)).toThrow(/embedded/);
});

it.runIf(process.env.CT_SLOW === "1")("plays and seeks together, changes view and exports a private choice or rejection", async () => {
  const { withBrowser } = await import("../src/cli/lib/browser.js");
  await withBrowser(async browser => {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(String(e)));
    page.on("request", r => { if (!r.url().startsWith("data:")) errors.push(r.url().slice(0, 60)); });
    // Playwright's unbranded Chromium may lack proprietary codecs. Exercise the same controls with VP9 there.
    const h264 = await page.evaluate(() => document.createElement("video").canPlayType('video/mp4; codecs="avc1.42E01E"'));
    const encode = (args: string[]) => execFileSync(process.env.HYPERFRAMES_FFMPEG_PATH || "ffmpeg", [
      "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=128x72:r=15:d=4", "-threads", "1", ...args, "pipe:1",
    ]).toString("base64");
    // Fragmented H.264 with B frames starts at 2/15s. A seek to 0.01s then
    // gets clamped after the seek settles. Supply a zero-origin study as the CLI does.
    const codec = h264 ? ["-c:v", "libx264", "-bf", "0"] : ["-c:v", "libvpx-vp9", "-lag-in-frames", "0"];
    const clip = encode([...codec, "-movflags", "frag_keyframe+empty_moov", "-f", "mp4"]);
    const poster = encode(["-frames:v", "1", "-f", "mjpeg"]);
    await page.setViewport({ width: 1280, height: 800 });
    await page.setContent(conceptPage(set, digest, media(clip, poster)));
    await page.waitForSelector("#play:enabled", { timeout: 5000 });
    expect(await page.$eval("h1", el => el.textContent)).toBe(set.title);
    expect(await page.$$eval("video", vs => new Set(vs.map(v => v.offsetLeft + v.parentElement!.offsetLeft)).size)).toBe(3);
    await page.click("#play");
    await page.waitForFunction(() => [...document.querySelectorAll("video")].every(v => v.currentTime > 0.1 && !v.paused));
    await page.click("#play");
    await page.focus("#seek");
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(() => [...document.querySelectorAll("video")].every(v => v.paused && !v.seeking && Math.abs(v.currentTime - 0.01) < 0.001));
    await page.click("article:nth-child(2) .film");
    expect(await page.$$eval("article:not([hidden]) h2", ns => ns.map(n => n.textContent))).toEqual(["BShadow"]);
    await page.click("#replay");
    await page.waitForFunction(() => [...document.querySelectorAll("video")].every(v => !v.paused));
    await page.waitForFunction(() => [...document.querySelectorAll("video")].every(v => v.paused && v.duration - v.currentTime < 0.001));
    await page.click("#play");
    await page.waitForFunction(() => [...document.querySelectorAll("video")].every(v => !v.paused && v.currentTime < 2));
    await page.click(".views button");
    await page.setViewport({ width: 360, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
    await page.click(".options label:nth-child(2) span");
    await page.type("#reason", "   ");
    expect(await page.$("#save:enabled")).toBeNull();
    await page.type("#reason", "Synthetic note");
    // Capture the actual JSON Blob without saving a review on the test machine.
    const download = () => page.evaluate(async () => {
      let note: Blob | undefined;
      URL.createObjectURL = (blob: Blob | MediaSource) => { note = blob as Blob; return "blob:test"; };
      HTMLAnchorElement.prototype.click = () => {};
      document.querySelector<HTMLButtonElement>("#save")!.click();
      return JSON.parse(await note!.text());
    });
    const expected = { version: 1, digest, choice: "shadow", reason: "Synthetic note" };
    expect(await download()).toEqual(expected);
    await page.click(".options label:last-child span");
    expect(await download()).toEqual({ ...expected, choice: "none" });
    expect(errors).toEqual([]);
  });
});
