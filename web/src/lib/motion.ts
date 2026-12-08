export function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Runs `step` with t from 0 to 1 over `duration` ms. Returns a cancel function. */
export function animate(duration: number, step: (t: number) => void): () => void {
  const start = performance.now();
  let frame = requestAnimationFrame(function tick(now) {
    const t = Math.min(1, Math.max(0, (now - start) / duration));
    step(t);
    if (t < 1) frame = requestAnimationFrame(tick);
  });
  return () => cancelAnimationFrame(frame);
}

export const easeOut = (t: number) => 1 - (1 - t) ** 3;
