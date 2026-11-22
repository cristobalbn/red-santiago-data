/**
 * Shared ECharts styling so every chart speaks the same visual language.
 * ECharts draws on canvas, so it needs literal colors instead of CSS variables;
 * `chartTheme` returns the palette for the active light/dark theme.
 */
/** Escapes text from the data before it goes into an HTML tooltip. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

export const CHART_FONT = "'Instrument Sans', system-ui, sans-serif";

export type ChartTheme = {
  ink: string;
  signal: string;
  signalSoft: string;
  graphite: string;
  muted: string;
  axis: string;
  axisLine: string;
  split: string;
  surface: string;
  inkFadeTop: string;
  inkFadeBottom: string;
};

const LIGHT: ChartTheme = {
  ink: "#171717",
  signal: "#d82641",
  signalSoft: "rgba(216, 38, 65, 0.10)",
  graphite: "#3f3f3f",
  muted: "#a3a3a3",
  axis: "#737373",
  axisLine: "#e5e5e5",
  split: "#efefef",
  surface: "#ffffff",
  inkFadeTop: "rgba(23, 23, 23, 0.12)",
  inkFadeBottom: "rgba(23, 23, 23, 0)",
};

const DARK: ChartTheme = {
  ink: "#ededed",
  signal: "#ff5265",
  signalSoft: "rgba(255, 82, 101, 0.14)",
  graphite: "#bdbdbd",
  muted: "#6b6b6b",
  axis: "#8f8f8f",
  axisLine: "#2a2a2c",
  split: "#222224",
  surface: "#141415",
  inkFadeTop: "rgba(237, 237, 237, 0.16)",
  inkFadeBottom: "rgba(237, 237, 237, 0)",
};

export function chartTheme(dark: boolean): ChartTheme {
  return dark ? DARK : LIGHT;
}

export const chartAnimation = {
  animationDuration: 720,
  animationEasing: "cubicOut",
  animationDurationUpdate: 320,
} as const;

/** Dark, compact tooltip; it reads well over both themes. */
export function chartTooltip(extra: Record<string, unknown> = {}) {
  return {
    trigger: "axis",
    confine: true,
    backgroundColor: "rgba(23, 23, 23, 0.95)",
    borderColor: "#333",
    borderWidth: 1,
    padding: [8, 12],
    extraCssText: "border-radius: 10px; box-shadow: 0 12px 32px -12px rgba(0,0,0,.45);",
    textStyle: { color: "#fafafa", fontSize: 12, fontFamily: CHART_FONT },
    axisPointer: { type: "line", lineStyle: { color: "#a3a3a3", type: "dashed" } },
    ...extra,
  };
}

export function categoryAxis(t: ChartTheme) {
  return {
    type: "category",
    axisTick: { show: false },
    axisLine: { lineStyle: { color: t.axisLine } },
    axisLabel: { color: t.axis, fontSize: 11, hideOverlap: true },
  } as const;
}

export function valueAxis(t: ChartTheme) {
  return {
    type: "value",
    axisLabel: { color: t.axis, fontSize: 11 },
    nameTextStyle: { color: t.axis, fontSize: 11 },
    splitLine: { lineStyle: { color: t.split, type: "dashed" } },
  } as const;
}

export function chartLegend(t: ChartTheme) {
  return {
    top: 0,
    left: 0,
    icon: "roundRect",
    itemWidth: 10,
    itemHeight: 10,
    itemGap: 16,
    textStyle: { color: t.axis, fontSize: 12 },
  } as const;
}
