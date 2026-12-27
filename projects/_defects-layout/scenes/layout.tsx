import { scene, Stage, Headline, Body, Path } from "continuity";

export default scene({
  view: ({ text }) => (
    <Stage bg="solid" grain={false}>
      <div class="absolute left-[200px] top-[160px] w-[320px] overflow-hidden whitespace-nowrap">
        <Body ct="clipped" class="text-fg">{text.clipped}</Body>
      </div>
      <p data-ct="layout.tiny" class="absolute left-[200px] top-[320px] text-[16px] text-fg">{text.tiny}</p>
      <Headline ct="edge" size="title" class="absolute left-[8px] top-[480px]">{text.edge}</Headline>
      <Body ct="dim" class="absolute left-[200px] top-[680px] text-[#ebe8e4]">{text.dim}</Body>
      <Headline ct="x1" size="title" class="absolute left-[600px] top-[820px]">{text.x1}</Headline>
      <Headline ct="x2" size="title" class="absolute left-[600px] top-[820px]">{text.x2}</Headline>
      <svg class="absolute left-[1200px] top-[240px]" width="160" height="160" stroke="black" fill="none" data-layout-ignore>
        <path data-ct="layout.no-dash" pathLength="1" d="M0 10H150" />
        <path data-ct="layout.no-length" stroke-dasharray="1" d="M0 50H150" />
        <path data-ct="layout.no-stroke" stroke="none" pathLength="1" stroke-dasharray="1" d="M0 90H150" />
        <path data-ct="layout.no-gaps" pathLength="1" stroke-dasharray="1 0" d="M0 100H150" />
        <path data-ct="layout.transparent" pathLength="1" stroke-opacity="0" stroke-dasharray="1" d="M0 110H150" />
        <g stroke-dasharray="1 1"><path data-ct="layout.inherited" pathLength="1" d="M0 130H150" /></g>
      </svg>
      <Path ct="kit-line" class="absolute left-[1200px] top-[420px]" width={160} height={20} viewBox="0 0 160 20" d="M0 10H150" />
    </Stage>
  ),
  motion: (m) => {
    m.enter("x1", "slideLeft", { at: 0.2, distance: 400, allow: ["travel-too-far"] });
    m.exit("x1", "fadeOut", { at: 1.2 });
    m.enter("x2", "slideRight", { at: 0.6, distance: 400, allow: ["travel-too-far"] }); // collides with x1 mid-motion
    m.tween(["no-dash", "no-length", "no-stroke", "no-gaps", "transparent", "inherited", "kit-line"],
      { draw: [0, 1] }, { at: 0.1, duration: 0.5, stagger: 0 });
  },
});
