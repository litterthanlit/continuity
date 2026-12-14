/** Evidence for a director comparing pilots, never a quality score. */
export interface PilotEvidence {
  copy: string[];
  typography: string[];
  positions: number[][];
  motion: string;
}

export function comparePilots(a: PilotEvidence, b: PilotEvidence, identical: boolean) {
  const sameCopy = !a.copy.length && !b.copy.length ? null : JSON.stringify(a.copy) === JSON.stringify(b.copy);
  const typography = JSON.stringify(a.typography) !== JSON.stringify(b.typography);
  // Positions are normalized to the frame. Ignore small shifts from font metrics.
  const layout = a.positions.length !== b.positions.length ||
    a.positions.some((p, i) => p.some((v, j) => Math.abs(v - b.positions[i][j]) > 0.06));
  const motion = a.motion !== b.motion;
  const warnings: string[] = [];
  if (sameCopy === false) warnings.push("Pilot copy differs. Keep the product and message constant for comparison.");
  if (identical) warnings.push("Rendered frames match. Vary layout and motion before choosing.");
  else if (!layout && !motion) warnings.push("No substantial change in framing or change in motion detected. Try a different composition or rhythm.");
  return { identical, sameCopy, typography, layout, motion, warnings };
}
