"use client";

import { useTheme } from "next-themes";

import { chartTheme, type ChartTheme } from "./theme";

/** Palette for the active theme; charts recompute their option when it changes. */
export function useChartTheme(): ChartTheme {
  const { resolvedTheme } = useTheme();
  return chartTheme(resolvedTheme === "dark");
}
