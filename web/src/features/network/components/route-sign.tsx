import { cn } from "@/lib/utils";

/** Picks black or white text for an operator color (WCAG relative luminance). */
function readableOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "#111" : "#fff";
}

const SIZES = {
  sm: "h-7 min-w-11 rounded-md px-1.5 text-[0.8125rem]",
  md: "h-10 min-w-16 rounded-lg px-2.5 text-lg",
  lg: "h-16 min-w-24 rounded-xl px-4 text-[2rem]",
};

/** The route code as a bus would show it: a solid plate in the operator's color. */
export function RouteSign({ code, color, size = "md", className }: { code: string; color: string | null; size?: keyof typeof SIZES; className?: string }) {
  const background = color ?? "#171717";
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center font-semibold tracking-[-0.03em] tabular-nums shadow-[inset_0_-2px_0_rgb(0_0_0/0.18),inset_0_1px_0_rgb(255_255_255/0.18)]",
        SIZES[size],
        className,
      )}
      style={{ backgroundColor: background, color: readableOn(background) }}
    >
      {code}
    </span>
  );
}
