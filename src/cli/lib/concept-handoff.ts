import type { ConceptSet } from "../../spec/concepts.js";
import { LAUNCH_BEATS, parseStoryboard } from "../../spec/storyboard.js";
import { directionSchema, profiles, type Direction } from "../../themes/direction.js";

// Keep author text literal when turning the selected route into Markdown.
const md = (s: string) => s.replace(/[\\`*_<>[\]]/g, "\\$&");

/** Build editable production sources. Only the selected concept can reach the builder. */
export function handoff(set: ConceptSet, id: string): { direction: Direction; treatment: string; storyboard: unknown } {
  const route = set.routes.find(r => r.id === id);
  if (!route) throw new Error(`Unknown concept ${id}`);
  const direction = directionSchema.parse({
    profile: route.profile,
    ...(set.theme && { theme: set.theme }),
    reason: route.premise,
    hook: route.opening,
    action: route.action,
    payoff: route.payoff,
    // A reference in a brief has no verified binding to the rendered product yet.
    claims: [{ kind: "pending", text: set.benefit }],
  });
  const { register, camera } = profiles[route.profile];
  const treatment = `# ${md(set.title)} · ${md(route.title)}

${set.duration}s · ${set.aspect} · ${route.profile} · ${register}

**Audience** ${md(set.audience)}
**Benefit** ${md(set.benefit)}

## Idea

${md(route.premise)} ${md(route.mechanism)}

## Arc

1. **Open** ${md(route.opening)}
2. **Action** ${md(route.action)}
3. **Turn** ${md(route.turn)}
4. **Payoff** ${md(route.payoff)}

**Call to action** ${md(set.cta)}

## Direction

- **Feeling** ${md(route.feeling)}
- **Frame** ${md(route.visualRule)}
- **Camera** ${camera}
- **Rhythm** ${md(route.rhythm)}
- **Sound** ${md(route.sound)}

## Before production

- **Budget** ${md(set.budget)}
- **Cost** ${md(route.cost)}
- **Risk to test** ${md(route.risk)}
- **Evidence to check** ${md(set.proof)}

Confirm the benefit, product states and CTA against the source before binding copy. Adjust the four beat times to the first readable frames.
`;

  // Give action and result the longest holds. Preserve fractional runtimes
  // exactly in milliseconds, including near the 60s cap for each scene.
  const total = Math.round(set.duration * 1000);
  const hold = Math.min(60_000, Math.round(total / 3));
  const hook = Math.floor((total - 2 * hold) / 2);
  const lengths = [hook, hold, hold, total - 2 * hold - hook];
  // Rough anchors give ct board four readable compositions without inventing
  // on-screen copy or creating drawn panels eligible for approval.
  const media = (id: string, anchor: string, note: string) => ({ id, anchor, role: "media", note });
  const wide = set.aspect === "16:9";
  const moments = [
    { note: route.opening, motion: route.visualRule, elements: [media("detail", "C2:D3", route.opening)] },
    { note: route.action, motion: route.mechanism, elements: [media("product", "B2:E4", route.action)] },
    {
      note: route.turn, motion: route.rhythm,
      elements: [
        media("product", wide ? "B2:B4" : "B2:E2", route.action),
        media("outcome", wide ? "D2:E4" : "B4:E4", route.turn),
      ],
    },
    {
      note: route.payoff, motion: `Hold the result through the CTA. ${route.feeling}`,
      elements: [media("outcome", "B2:E3", route.payoff), { id: "cta", role: "cta", anchor: "C4:D4" }],
    },
  ];
  const storyboard = parseStoryboard({
    title: set.title,
    logline: route.premise,
    format: { aspect: set.aspect, fps: 30 },
    theme: set.theme,
    register,
    scenes: LAUNCH_BEATS.map((launch, i) => {
      const { note, motion, elements } = moments[i];
      return {
        id: launch, duration: lengths[i] / 1000, intent: `${launch} · ${note}`, motion,
        beats: [{ id: launch, launch, at: 0, note }],
        elements,
        text: launch === "payoff" ? { cta: set.cta } : {},
      };
    }),
  });
  if (!storyboard.ok) throw new Error(storyboard.issues.join("\n"));
  return { direction, treatment, storyboard: storyboard.value };
}
