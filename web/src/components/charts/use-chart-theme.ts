import { chartTheme, type ChartTheme } from "./theme";

/** Palette for the app's dark theme. */
export function useChartTheme(): ChartTheme {
  return chartTheme(true);
}
