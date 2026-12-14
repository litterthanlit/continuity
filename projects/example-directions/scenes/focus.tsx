import { El, Headline, Stage, scene } from "continuity";

// The same clock, interaction and copy in each take. The paper cutout and the
// fine instrument marks share a pivot so the hand still lands on the hour.
export default scene({
  view({ text, theme, direction }) {
    const style = direction?.treatment;
    const playful = style?.layout === "poster";
    const column = style?.layout === "column";
    const center = style?.layout === "center";
    const c = theme.colors;
    const x = playful ? 490 : center ? 960 : 1400;
    const y = center ? 362 : 540;
    const size = center ? 510 : 720;
    return (
      <Stage bg="solid">
        <El ct="dial" data-ct-ui class="absolute" style={{ left: x-size/2, top: y-size/2, width: size, height: size }}>
          <svg viewBox="0 0 720 720" class="absolute inset-0">
            {playful && Array.from({ length: 16 }, (_, i) =>
              <circle key={i} cx="360" cy="82" r="82" fill={c["accent-tint"]} transform={`rotate(${i * 22.5} 360 360)`} />
            )}
            <circle cx="360" cy="360" r="300" fill={playful ? c.fg : c["surface-1"]} stroke={column ? c.accent : c["accent-tint"]} strokeWidth={column ? 3 : 12} />
            {Array.from({ length: 60 }, (_, i) => (
              <path key={i} d={i % 5 ? "M360 90v10" : "M360 90v38"} transform={`rotate(${i * 6} 360 360)`}
                stroke={playful ? c.canvas : c.fg} strokeWidth={i % 5 ? 3 : playful ? 16 : 7} strokeLinecap="round" />
            ))}
            <path d="M360 166 A194 194 0 0 1 528 457" fill="none" stroke={playful ? c["accent-tint"] : c["accent-text"]} strokeWidth={column ? 5 : 42} strokeLinecap="round" />
          </svg>
          <El ct="hand" class="absolute inset-0">
            <svg viewBox="0 0 720 720">
              <path d="M360 406V150" stroke={playful ? c.canvas : c.accent} strokeWidth={playful ? 32 : 14} strokeLinecap="round" />
              <circle cx="360" cy="360" r="36" fill={playful ? c.canvas : c.fg} />
              <circle cx="360" cy="360" r="12" fill={c["accent-tint"]} />
            </svg>
          </El>
        </El>
        <div class="absolute flex flex-col gap-[32px]" style={{
          left: center ? 240 : playful ? 985 : 172, top: center ? 640 : column ? 230 : 340,
          width: center ? 1440 : column ? 580 : 800, alignItems: center ? "center" : "flex-start",
        }}>
          <El ct="name" class="text-title font-title">{text.name}</El>
          <Headline ct="headline">{text.headline}</Headline>
          <El ct="state" class="flex items-center gap-[18px] text-body">
            <span class="bg-accent rounded-full" style={{ width: 22, height: 22 }} />{text.state}
          </El>
        </div>
      </Stage>
    );
  },
  motion(m, { direction }) {
    const style = direction?.treatment;
    const playful = style?.layout === "poster";
    m.enter("dial", "fade", { at: 0 });
    m.enter("name", direction?.register === "energetic" ? "wipeRight" : "fade", { at: "open" });
    m.enter("headline", style?.entrance ?? "rise", { at: `open+${style?.delay ?? 0.1}`, split: "lines", ease: playful ? "pop" : "responsive" });
    m.tween("hand", { rotate: [0, 120] }, { at: "turn", duration: "linger", ease: playful ? "pop" : "inOut" });
    m.enter("state", playful ? "settle" : direction?.register === "energetic" ? "wipeRight" : "fade", { at: "confirm" });
    if (style && style.push > 1) m.camera({ scale: [1, style.push] });
  },
});
