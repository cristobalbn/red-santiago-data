/**
 * Tree-shaken ECharts with only the pieces the app uses. Loaded on demand by
 * <EChart> in the browser: charts draw on canvas, so the server never needs it.
 */
import { BarChart, LineChart } from "echarts/charts";
import {
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  TooltipComponent,
} from "echarts/components";
import * as echarts from "echarts/core";
import { LegacyGridContainLabel } from "echarts/features";
import { CanvasRenderer } from "echarts/renderers";

echarts.use([
  BarChart,
  LineChart,
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  TooltipComponent,
  LegacyGridContainLabel,
  CanvasRenderer,
]);

export { echarts };
