/** `line-gradient` expressions for the luminous trail of a route. Pure. */

function rgba(hex: string, alpha: number, whiten = 0): string {
  const channels = [1, 3, 5].map((i) => {
    const channel = parseInt(hex.slice(i, i + 2), 16);
    return Math.round(channel + (255 - channel) * whiten);
  });
  return `rgba(${channels.join(",")},${alpha})`;
}

/** Share of the line that fades into the bright head. */
const TAIL = 0.14;

/**
 * Without a head the line brightens from A to B. With one, the covered part ends
 * in light and what is left is `ahead` times as visible (0 while it is drawn).
 */
export function trail(color: string, head: number | null, ahead = 0.35): unknown[] {
  const ramp = ["interpolate", ["linear"], ["line-progress"]];
  if (head === null || head >= 1) return [...ramp, 0, rgba(color, 1), 1, rgba(color, 1, 0.55)];
  // Stops must be strictly ascending inside (0, 1).
  const at = Math.min(0.997, Math.max(0.002, head));
  const tail = Math.max(0.001, at - TAIL);
  return [...ramp, 0, rgba(color, 1), tail, rgba(color, 1), at, rgba(color, 1, 0.85), at + 0.002, rgba(color, ahead), 1, rgba(color, ahead)];
}
