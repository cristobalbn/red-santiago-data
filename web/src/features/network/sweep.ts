/**
 * The network map lights up from the middle of the city outwards: stops are
 * grouped in distance bands and a wave of light crosses them. Pure.
 */

export const SWEEP_BANDS = 14;
/** Bands that stay lit, fading, behind the wavefront. */
const TRAIL = 5;

const median = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];

/** Band of each point: 0 at the median of the network, the last one at its edge. */
export function sweepBands(points: readonly (readonly [number, number, ...unknown[]])[]): number[] {
  if (points.length === 0) return [];
  const lon = median(points.map((point) => point[0]));
  const lat = median(points.map((point) => point[1]));
  const shrink = Math.cos((lat * Math.PI) / 180);
  const distances = points.map((point) => Math.hypot((point[0] - lon) * shrink, point[1] - lat));
  // A few far-away stops must not squeeze the whole city into the first bands.
  const edge = distances.toSorted((a, b) => a - b)[Math.floor((points.length - 1) * 0.97)] || 1;
  return distances.map((distance) => Math.min(SWEEP_BANDS - 1, Math.floor((distance / edge) * SWEEP_BANDS)));
}

/** Light of a band (0 to 1) at the moment `t` (0 to 1) of the sweep; it ends dark. */
export function sweepLight(band: number, t: number): number {
  const age = t * (SWEEP_BANDS + TRAIL) - band;
  if (age <= 0) return 0;
  return age < 1 ? age : Math.max(0, 1 - (age - 1) / TRAIL);
}
