import { execFileSync } from "node:child_process";
import sharp from "sharp";
import { expect, it } from "vitest";
import { libraryPage, type LibraryCard } from "../src/cli/lib/library-page.js";

const card: LibraryCard = {
  id: "studio/turn", scope: "studio", title: "Keep it legible", category: "Physical controls", tags: ["scale", "dial"],
  from: 63, to: 111, fps: 24, source: "Test dial", outcome: "reference", media: "data:image/jpeg;base64,YWJj",
  principle: "Keep the mark still.", why: "The reading is stable.", applies: "Large devices", failure: "Moving both edges",
  reviewer: "Studio", example: "Turn just the hand.", rights: "Fixture only",
};

it("embeds only the visible study and its timed, cited instruction", () => {
  const x = '</template><script>alert("bad")</script>';
  const injected = { ...card, id: x, title: x, source: x, tags: [x], category: x, reviewer: x, example: x, secret: "omitted notecard" };
  const page = libraryPage([injected, { ...card, outcome: "rejected" }]);
  expect(page).not.toContain(x);
  expect(page).not.toContain("omitted notecard");
  expect(page).toContain("&lt;/template&gt;&lt;script&gt;alert(&quot;bad&quot;)&lt;/script&gt;");
  expect(page).toContain("00:02:15 – 00:04:15");
  expect(page).toContain("frames 63–110");
  expect(page).toContain("Why it failed");
  expect(page).toContain("Rejected · Moving both edges");
  expect(page).toContain("default-src 'none'");
  expect(page).toContain("script-src 'sha256-");
  expect(page).toContain("SIL Open Font License");
  expect(page.match(/<script>/g)).toHaveLength(1);
  expect(libraryPage([{ ...card, scope: "private" }])).toContain('class="private">Private');
  expect(libraryPage([])).toContain("No studies in this collection yet.");
});

it("refuses mixed scopes, invalid ranges, external or executable media", () => {
  expect(() => libraryPage([card, { ...card, scope: "private" }])).toThrow("separately");
  for (const patch of [
    { fps: 0 }, { from: -1 }, { from: 111 }, { to: 66.5 }, { media: card.media + '" onclick="test()' },
    { media: "https://example.test/clip.mp4" }, { media: "data:image/svg+xml;base64,YWJj" },
  ]) expect(() => libraryPage([{ ...card, ...patch }])).toThrow();
});

it.runIf(process.env.CT_SLOW === "1")("plays locally, keeps sound opt-in, filters and cites both outcomes", async () => {
  const { withBrowser } = await import("../src/cli/lib/browser.js");
  await withBrowser(async browser => {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(String(e)));
    page.on("request", r => { if (!r.url().startsWith("data:")) errors.push(r.url().slice(0, 60)); });
    const h264 = await page.evaluate(() => document.createElement("video").canPlayType('video/mp4; codecs="avc1.42E01E"'));
    const codec = h264 ? ["-c:v", "libx264", "-bf", "0", "-c:a", "aac"]
      : ["-c:v", "libvpx-vp9", "-lag-in-frames", "0", "-c:a", "libopus"];
    const bytes = execFileSync(process.env.HYPERFRAMES_FFMPEG_PATH || "ffmpeg", [
      "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=160x90:r=24:d=2",
      "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo:d=2", "-threads", "1",
      ...codec, "-movflags", "frag_keyframe+empty_moov", "-f", "mp4", "pipe:1",
    ]);
    const still = await sharp({ create: { width: 160, height: 90, channels: 3, background: "#112233" } }).webp().toBuffer();
    const items: LibraryCard[] = [
      { ...card, media: "data:video/mp4;base64," + bytes.toString("base64") },
      { ...card, id: "studio/crop", tags: ["composition"], title: "Hide the clock", category: "Camera", outcome: "rejected",
        media: "data:image/webp;base64," + still.toString("base64") },
    ];
    await page.setOfflineMode(true);
    await page.setViewport({ width: 1280, height: 840 });
    await page.setContent(libraryPage(items));
    await page.evaluate(() => { Object.defineProperty(navigator, "clipboard", { value: undefined }); });
    await page.waitForSelector("#play:enabled", { timeout: 5000 });
    const muted = () => page.$eval("#stage video", v => (v as HTMLVideoElement).muted);
    expect(await muted()).toBe(true);
    await page.click("#play");
    await page.waitForFunction(() => document.querySelector<HTMLVideoElement>("#stage video")!.currentTime > .1);
    await page.click("#audio");
    expect(await muted()).toBe(false);
    await page.focus('input[type="range"]');
    await page.keyboard.press("Home");
    await page.waitForFunction(() => {
      const v = document.querySelector<HTMLVideoElement>("#stage video")!;
      return v.paused && v.currentTime === 0;
    });
    await page.waitForSelector(".thumb canvas");
    await page.click("#next");
    expect(await page.$("#stage img")).toBeTruthy();
    expect(await page.$("#controls[hidden]")).toBeTruthy();
    await page.click("#more");
    expect(await page.$eval("#notes", e => e.textContent)).toContain("Fixture only");
    await page.click("#copy");
    const citation = await page.$eval("#manual", e => (e as HTMLTextAreaElement).value);
    expect(citation).toContain("studio/crop");
    expect(citation).toContain("Rejected · Moving both edges");
    await page.click("#rejected");
    expect(await page.$$("li:not([hidden])")).toHaveLength(1);
    await page.select("#category", "Physical controls");
    expect(await page.$("#study[hidden]")).toBeTruthy();
    await page.click("#clear");
    await page.type('input[type="search"]', "scale dial");
    expect(await page.$$("li:not([hidden])")).toHaveLength(1);
    expect(await muted()).toBe(true);
    await page.select("#category", "");
    await page.setViewport({ width: 320, height: 640 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    expect(errors).toEqual([]);
  });
}, 60_000);
