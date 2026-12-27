import { z } from "zod";
import { SceneSchema } from "./storyboard.js";

const token = z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/);
const line = (max: number) => z.string().min(1).max(max).refine(
  value => value === value.trim() && !/[\p{Cc}\p{Cs}\p{Cf}\p{Zl}\p{Zp}]/u.test(value),
);
export const libraryTags = z.array(token).min(1).max(8).refine(tags => new Set(tags).size === tags.length);
export const reviewerName = line(80);
const digest = z.string().regex(/^[0-9a-f]{64}$/);
export const libraryScope = z.enum(["studio", "private"]);
const fields = {
  title: line(84),
  category: z.enum(["UI proof", "Typography", "Physical controls", "Camera", "Pacing", "Sound"]),
  tags: libraryTags,
  from: z.int().nonnegative(),
  to: z.int().positive(),
  principle: line(240),
  why: line(400),
  failure: line(400),
  applies: line(240),
  example: line(400),
  rights: line(320),
  outcome: z.enum(["reference", "rejected"]),
};
const clocks = {
  fps: z.int().positive().max(120), source: line(140),
};
const ordered = (row: { from: number; to: number }) => row.to > row.from;

export const libraryStudy = z.strictObject({
  ...fields, ...clocks, id: z.string().regex(/^studio\/[a-z][a-z0-9-]{0,62}$/),
  reviewer: reviewerName, sha256: digest, sourceSha256: digest,
}).refine(ordered);
export const libraryManifest = z.strictObject({
  version: z.literal(1), entries: z.array(libraryStudy).min(1),
}).refine(({ entries }) => new Set(entries.map(e => e.id)).size === entries.length);

export const librarySuggestion = z.strictObject({
  ...fields, version: z.literal(1), board: digest, scene: SceneSchema.shape.id,
  usage: libraryScope,
}).refine(ordered);
export type LibrarySuggestion = z.infer<typeof librarySuggestion>;

const decision = z.strictObject({
  scope: libraryScope, reviewer: reviewerName, reviewedAt: z.iso.datetime(), digest,
});
const entry = z.strictObject({
  id: z.uuid(), workspace: digest, project: digest, slug: z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/),
  suggestion: librarySuggestion, createdAt: z.iso.datetime(), evidence: digest, render: digest,
  fps: clocks.fps, decision: decision.nullable(),
}).refine(e => e.decision?.scope !== "studio" || e.suggestion.usage === "studio");
export const libraryState = z.strictObject({
  version: z.literal(1), entries: z.array(entry),
  removed: z.array(libraryStudy.shape.id),
}).refine(s => new Set(s.entries.map(e => e.id)).size === s.entries.length && new Set(s.removed).size === s.removed.length);

export type LibraryState = z.infer<typeof libraryState>;
export type LibraryEntry = z.infer<typeof entry>;
