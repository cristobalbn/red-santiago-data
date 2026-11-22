"use client";

import { cn } from "@/lib/utils";

type SegmentedProps<T extends string> = {
  label: string;
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
};

/** Small toggle group for chart filters (aria-pressed buttons). */
export function Segmented<T extends string>({ label, options, value, onChange, className }: SegmentedProps<T>) {
  return (
    <div role="group" aria-label={label} className={cn("flex w-fit max-w-full flex-wrap gap-0.5 rounded-lg border bg-muted/50 p-0.5", className)}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
          className="min-h-7 rounded-md px-2.5 text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30 aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-surface motion-safe:transition-[color,background-color,box-shadow]"
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
