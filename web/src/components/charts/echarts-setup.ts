/**
 * Tree-shaken ECharts with only the pieces the app uses. Loaded on demand by
 * <EChart> in the browser: charts draw on canvas, so the server never needs it.
 */
import { BarChart, HeatmapChart, LineChart, PieChart, RadarChart, ScatterChart } from "echarts/charts";
import {
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  RadarComponent,
  TooltipComponent,
  VisualMapComponent,
} from "echarts/components";
import * as echarts from "echarts/core";
import { LegacyGridContainLabel } from "echarts/features";
import { CanvasRenderer } from "echarts/renderers";

echarts.use([
  BarChart,
  LineChart,
  HeatmapChart,
  ScatterChart,
  PieChart,
  RadarChart,
  GridComponent,
  RadarComponent,
  VisualMapComponent,
  LegendComponent,
  MarkLineComponent,
  TooltipComponent,
  LegacyGridContainLabel,
  CanvasRenderer,
]);

export { echarts };
