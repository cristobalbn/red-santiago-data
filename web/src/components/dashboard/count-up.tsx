"use client";

import { useLayoutEffect, useRef } from "react";

import { countUpText } from "@/lib/count-up";
import { animate, easeOut, prefersReducedMotion } from "@/lib/motion";

/**
 * A figure that counts up once, when it arrives. The server sends the final
 * value; only the existing text node is rewritten, so React keeps owning it.
 */
export function CountUp({ value, className }: { value: string; className?: string }) {
  const ref = useRef<HTMLElement>(null);
  const done = useRef(false);

  useLayoutEffect(() => {
    const text = ref.current?.firstChild;
    if (!text) return;
    if (done.current || prefersReducedMotion()) {
      text.nodeValue = value;
      return;
    }
    text.nodeValue = countUpText(value, 0);
    const cancel = animate(800, (t) => {
      text.nodeValue = countUpText(value, easeOut(t));
      done.current = t === 1;
    });
    return cancel;
  }, [value]);

  return <dd ref={ref} className={className}>{value}</dd>;
}
