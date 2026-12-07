import Link from "next/link";
import type { ComponentProps } from "react";

/**
 * A link only for who may open the page; otherwise plain content, so nothing
 * points at (or prefetches) a page the user cannot see.
 */
export function MaybeLink({ enabled, href, className, children, ...props }: ComponentProps<typeof Link> & { enabled: boolean }) {
  return enabled
    ? <Link href={href} className={className} {...props}>{children}</Link>
    : <span className={className}>{children}</span>;
}
