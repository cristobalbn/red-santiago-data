"use client";

import Link from "next/link";
import { type ComponentProps, type ReactNode, useEffect, useSyncExternalStore, ViewTransition } from "react";

/**
 * Carries one element from a list into its detail page. The detail data is not
 * prefetched, so the clicked element is kept and shown in the loading state:
 * that is what lets it travel in the same commit as the navigation.
 */

let carried: ReactNode = null;
const subscribe = () => () => {};

/** Same name on both sides makes the browser morph one into the other. */
export function Shared({ name, children }: { name: string; children: ReactNode }) {
  return (
    <ViewTransition name={name} share="morph" default="none">
      {children}
    </ViewTransition>
  );
}

export function SharedLink({ carry, onClick, ...props }: ComponentProps<typeof Link> & { carry: ReactNode }) {
  return (
    <Link
      {...props}
      onClick={(event) => {
        // A modified click opens another tab: nothing travels in this one.
        if (!(event.metaKey || event.ctrlKey || event.shiftKey)) carried = carry;
        onClick?.(event);
      }}
    />
  );
}

/** What the visitor clicked, or `fallback` when the page was opened directly. */
export function Carried({ fallback }: { fallback: ReactNode }) {
  return useSyncExternalStore(subscribe, () => carried, () => null) ?? fallback;
}

/** Placed in the loaded page: the element has arrived. */
export function Arrived() {
  useEffect(() => {
    carried = null;
  }, []);
  return null;
}
