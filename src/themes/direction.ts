import { treatments } from "./studio.js";
import { z } from "zod";

// Shared vocabulary for directors, scene code and the preview command.
export const profiles = {
  cinematic: { composition: "One hero object, strong silhouette, negative space", camera: "Slow push into the decisive detail", rhythm: "Anticipation, reveal, long payoff", register: "calm" },
  playful: { composition: "Oversized rounded shapes and asymmetric clusters", camera: "Follow the interaction with a short spring", rhythm: "Call, response, rest", register: "energetic" },
  editorial: { composition: "Type leads on a strict edge, image as counterpoint", camera: "Locked frame with moving masks", rhythm: "Phrase cuts with reading pauses", register: "calm" },
  social: { composition: "Single large benefit inside feed safe areas", camera: "Punch into the result, cut on movement", rhythm: "Short bursts alternating with clear holds", register: "energetic" },
  enterprise: { composition: "One legible UI task beside its outcome", camera: "Steady overview, selective close-up", rhythm: "Action, confirmation, proof", register: "calm" },
  material: { composition: "Macro detail and a recognizable object silhouette", camera: "Orbit into a stable frontal pose", rhythm: "Build light, reveal form, hold the mark", register: "calm" },
} as const;

export const profileName = z.enum(profilesKeys());
function profilesKeys() {
  return Object.keys(profiles) as (keyof typeof profiles)[];
}
const line = z.string().trim().min(1).max(1000);
export const directionSchema = z.object({
  profile: profileName,
  studio: z.boolean().optional(),
  theme: z.enum(["litt-dark", "litt-light"]).optional(),
  reason: line,
  hook: line,
  action: line,
  payoff: line,
  productSha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  claims: z.array(z.object({
    text: line,
    kind: z.enum(["illustrative", "verified", "pending"]),
    source: line.optional(),
  }).strict().refine(c => c.kind !== "verified" || !!c.source, "Verified claims need a source")).default([]),
}).strict();

export type Direction = z.infer<typeof directionSchema>;
export function resolveDirection(d: Direction) {
  return { ...d, ...profiles[d.profile], treatment: d.studio ? treatments[d.profile] : undefined };
}
