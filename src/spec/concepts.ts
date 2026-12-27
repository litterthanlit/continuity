import { z } from "zod";
import { directionSchema, profileName } from "../themes/direction.js";
import { StoryboardSchema, strict } from "./storyboard.js";

// These fields also appear in the terminal, the comparison and treatment.md.
const line = z.string().max(1000)
  .regex(/^[^\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]*$/u, "Use a single line without control or formatting characters")
  .trim().regex(/[\p{L}\p{N}]/u, "Write a description");
// Route IDs become poster filenames too. Avoid reserved device names on Windows.
const filename = z.string().refine(s => !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/.test(s), "Use a portable filename");
const routeId = filename.max(64)
  .regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/, "Use a lowercase kebab-case id starting with a letter")
  .refine(id => id !== "none", "The id none is reserved for rejecting all three routes");
const route = strict({
  id: routeId,
  title: line,
  premise: line,
  opening: line,
  mechanism: line,
  action: line,
  turn: line,
  payoff: line,
  feeling: line,
  visualRule: line,
  rhythm: line,
  sound: line,
  cost: line,
  risk: line,
  profile: profileName,
  clip: filename.max(128).regex(/^[a-z0-9][a-z0-9_-]*\.mp4$/, "Use a flat lowercase filename such as decision.mp4"),
  posterAt: z.number().nonnegative(),
});
export type ConceptRoute = z.infer<typeof route>;

// Catch literal restylings while preserving word order, numbers and cause/effect.
// The written critic still needs to judge paraphrases and the actual footage.
const styling = new Set([
  "red", "orange", "yellow", "green", "blue", "purple", "pink", "black", "white", "grey", "gray", "teal", "navy",
  "dark", "light", "warm", "cool", "colour", "color", "palette", "theme", "gradient",
  "bold", "italic", "sans", "serif", "mono", "font", "typeface", "typography",
  "cut", "fade", "crossfade", "dissolve", "wipe", "transition",
]);
function comparable(text: string, story: boolean) {
  const normal = text.normalize("NFKC").toLowerCase();
  const words = normal.match(/#[a-f0-9]{3,8}\b|[\p{L}\p{M}\p{N}]+/gu) ?? [];
  if (!story) return words.join(" ");
  const content = words.filter(word => !styling.has(word) && !word.startsWith("#"));
  const plain = content.join(" ");
  return content.at(-1) === words.at(-1) ? plain : plain.replace(/\s+(?:in|with|on|using|via)(?: an?)?$/, "");
}

export const conceptSetSchema = strict({
  version: z.literal(1),
  title: line,
  audience: line,
  benefit: line,
  proof: line,
  cta: line,
  budget: line,
  aspect: StoryboardSchema.shape.format.shape.aspect,
  theme: directionSchema.shape.theme,
  // Four launch scenes of up to 60 seconds each.
  duration: z.number().min(1).max(240).multipleOf(0.001),
  routes: z.array(route).length(3),
}).superRefine(({ routes }, ctx) => {
  for (const key of ["id", "clip", "title", "premise", "mechanism", "opening", "turn"] as const) {
    const seen = new Map<string, string>();
    routes.forEach((r, i) => {
      const story = key !== "id" && key !== "clip" && key !== "title";
      const value = key === "id" || key === "clip" ? r[key] : comparable(r[key], story);
      const previous = seen.get(value);
      if (previous) ctx.addIssue({
        code: "custom", path: ["routes", i, key],
        message: `Route ${r.id} repeats the ${key} of ${previous}.` +
          (story ? " Change how the story unfolds. Styling alone does not distinguish a concept." : " Choose a unique value."),
      });
      seen.set(value, r.id);
    });
  }
});
export type ConceptSet = z.infer<typeof conceptSetSchema>;

const observation = line.min(8, "Describe what you observed in the motion test");
const judgment = strict({
  id: routeId,
  specificity: observation,
  logoSwap: observation,
  recall: observation,
  surprise: observation,
  weakness: observation,
  verdict: z.enum(["present", "revise"]),
  alternative: line.min(12, "Describe a concrete alternative").optional(),
}).refine(r => r.verdict !== "revise" || !!r.alternative, {
  path: ["alternative"], message: "Give a concrete alternative for a route that needs revision",
});
export const conceptReviewSchema = strict({
  version: z.literal(1),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  independent: z.literal(true),
  watched: z.boolean(),
  sampled: z.literal(true).optional(),
  routes: z.array(judgment).length(3),
}).refine(r => r.watched !== !!r.sampled, {
  path: ["watched"], message: "Report full playback, or set watched to false and sampled to true for preliminary notes.",
}).refine(r => new Set(r.routes.map(j => j.id)).size === r.routes.length, {
  path: ["routes"], message: "Review each route exactly once",
});
export type ConceptReview = z.infer<typeof conceptReviewSchema>;

export function validateReview(set: ConceptSet, review: ConceptReview): void {
  const remaining = new Map(set.routes.map(r => [r.id, r]));
  for (const { id, verdict, alternative, weakness } of review.routes) {
    const r = remaining.get(id);
    if (!r) throw new Error(`Unknown or duplicate concept review for ${id}`);
    remaining.delete(id);
    if (verdict === "revise") {
      const proposal = comparable(alternative ?? "", true);
      if (!proposal || [r.premise, r.mechanism, r.opening, r.turn, weakness].some(s => comparable(s, true) === proposal))
        throw new Error(`Give ${id} a new alternative that changes the story.`);
    }
  }
  if (remaining.size) throw new Error(`Missing concept review for ${[...remaining.keys()].join(", ")}`);
}
