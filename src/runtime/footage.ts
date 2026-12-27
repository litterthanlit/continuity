export interface FrameStrip {
  first: number;
  count: number;
  folder: string;
  ext: "jpg" | "png";
}

/** Geometry-only audits skip decoding. For real pictures, both hosts wait
 * for decode before capture. Never display a stale image outside its window. */
export function footageIn(scene: Element, start: number, fps: number) {
  const images = Array.from(scene.querySelectorAll<HTMLImageElement>("img[data-ct-strip]"),
    img => ({ img, strip: JSON.parse(img.getAttribute("data-ct-strip")!) as FrameStrip }));
  if (!images.length) return;
  return async (time: number) => {
    const frame = Math.floor((start + time) * fps + 1e-6);
    await Promise.all(images.map(async ({ img, strip }) => {
      const n = frame - strip.first;
      if (n < 0 || n >= strip.count) {
        img.style.display = "none";
        return;
      }
      img.style.display = "block";
      const src = strip.folder + "/" + n + "." + strip.ext;
      if (img.getAttribute("src") !== src) img.src = src;
      await img.decode();
    }));
  };
}
