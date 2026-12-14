import { defineTheme } from "./index.js";
import type { Direction } from "./direction.js";
import type { KitName } from "./kits.js";
import type { EnterPreset } from "../motion/presets.js";

interface Treatment {
  mode: "light" | "dark";
  type: KitName;
  // canvas, ink, secondary ink, action, on-action, tinted surface
  palette: readonly [string, string, string, string, string, string];
  radius: number;
  layout: "center" | "poster" | "column" | "split";
  entrance: EnterPreset;
  push: number;
  delay: number;
}

export const treatments = {
  cinematic: { mode: "dark", type: "serif", palette: ["#14121c","#fff6e5","#cec3bc","#ffbc76","#201416","#372734"], radius: 4, layout: "center", entrance: "fade", push: 1.03, delay: 0.18 },
  playful: { mode: "light", type: "round", palette: ["#fff0c8","#39164b","#654065","#8023c9","#ffffff","#ffc0de"], radius: 44, layout: "poster", entrance: "settle", push: 1.025, delay: 0.06 },
  editorial: { mode: "light", type: "serif", palette: ["#f6f1e8","#241d18","#655349","#a22a12","#ffffff","#e7dccc"], radius: 0, layout: "column", entrance: "maskUp", push: 1, delay: 0.14 },
  social: { mode: "dark", type: "round", palette: ["#131813","#f9fff3","#c9d2c0","#ceff43","#131813","#283824"], radius: 24, layout: "center", entrance: "slideLeft", push: 1.04, delay: 0.04 },
  enterprise: { mode: "light", type: "litt", palette: ["#eff5fb","#10223e","#465874","#1548bb","#ffffff","#cedffd"], radius: 8, layout: "split", entrance: "rise", push: 1, delay: 0.1 },
  material: { mode: "dark", type: "litt", palette: ["#0b1c1c","#ecfaf3","#a4c5bd","#80e8bf","#072423","#164039"], radius: 12, layout: "column", entrance: "settle", push: 1.02, delay: 0.16 },
} as const satisfies Record<Direction["profile"], Treatment>;

export function studioTheme(profile: Direction["profile"]) {
  const { mode, type, palette, radius } = treatments[profile];
  const [canvas, fg, muted, accent, onAccent, tint] = palette;
  return defineTheme("litt-" + mode, {
    name: "studio-" + profile, type, description: profile + " studio treatment",
    colors: { canvas, fg, "fg-muted": muted, "fg-subtle": muted, accent,
      "accent-fg": onAccent, "accent-text": accent, "accent-tint": tint, focus: accent },
    radius: { control: radius, surface: radius * 2 },
  });
}
