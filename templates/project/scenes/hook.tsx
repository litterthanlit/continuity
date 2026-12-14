import { scene, Stage, Safe, Stack, Label, Headline } from "continuity";

// litt: asymmetric and left-aligned, a label 8px above the one display line,
// over the accent field. Rank comes from weight, two inks and space; over a field
// the label takes the fg ink (the muted one fails contrast on the brighter colours).
export default scene({
  view: ({ text, direction }) => {
    const treatment = direction?.treatment;
    if (treatment) {
      const layout = {
        center: "items-center text-center max-w-[1250px]",
        poster: "absolute bottom-[14%] right-[8%] items-end text-right max-w-[85%]",
        column: "absolute top-[10%] left-[6%] max-w-[65%]",
        split: "absolute left-[8%] max-w-[82%]",
      }[treatment.layout];
      return (
        <Stage bg="solid">
          <Safe class="flex items-center justify-center">
            <Stack gap={24} class={layout}>
              <Label ct="label">{text.label}</Label>
              <Headline ct="headline">{text.headline}</Headline>
            </Stack>
          </Safe>
        </Stage>
      );
    }
    return (
      <Stage bg={direction?.profile === "editorial" ? "solid" : "gradient"} gradient="accent">
        <Safe>
          <Stack gap={8} class={direction?.profile === "editorial" ? "absolute top-[96px] left-[96px] max-w-[1200px]" : "absolute bottom-[96px] left-[96px] max-w-[1200px]"}>
            <Label ct="label" class="text-fg">{text.label}</Label>
            <Headline ct="headline">{text.headline}</Headline>
          </Stack>
        </Safe>
      </Stage>
    );
  },
  motion: (m, { direction }) => {
    m.enter("label", direction?.studio && direction.register === "energetic" ? "wipeRight" : "fade", { at: "b1" });
    const treatment = direction?.treatment;
    if (treatment) {
      m.enter("headline", treatment.entrance, { at: `b1+${treatment.delay}`, split: "lines" });
      if (treatment.push > 1) m.camera({ scale: [1, treatment.push] });
      return;
    }
    m.enter("headline", "maskUp", { at: "b1+0.08", split: "lines", ease: "expressive" });
    if (direction?.profile !== "editorial") m.camera({ scale: [1, 1.03] });
  },
});
