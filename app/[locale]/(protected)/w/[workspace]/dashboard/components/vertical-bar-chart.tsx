"use client";

import { chartPointAction } from "./chart-point-action";

import type { ChartDataPoint } from "./chart.types";

import { Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from "recharts";
import { observer } from "mobx-react-lite";
import { useReducedMotion } from "framer-motion";

import { useChartFormatter } from "./use-chart-formatter";
import { ChartTooltip } from "@/components/chart/chart-tooltip";

import {
  CHART_MAX_BAR_SIZE,
  TruncatedTick,
  chartAxisProps,
  chartBarCursor,
  chartGridProps,
  displayOrder,
  estimateTextWidth,
  useCategoryXAxisLayout,
} from "./chart-theme";
import { DashboardChartContainer } from "./dashboard-chart-container";

type Props = {
  currency?: string | null;
  chartData: ChartDataPoint[];
  colors: string[];
  reverseXAxis?: boolean;
  reverseYAxis?: boolean;
  allowDecimals?: boolean;
};

export const VerticalBarChart = observer(
  ({ currency, chartData, colors, reverseXAxis, reverseYAxis, allowDecimals = true }: Props) => {
    const formatValue = useChartFormatter(currency);
    const reducedMotion = useReducedMotion();
    const widestValue = Math.max(0, ...chartData.map((entry) => Math.abs(entry.value)));
    const valueAxisWidth = estimateTextWidth(formatValue(widestValue, true)) + 20;
    const axis = useCategoryXAxisLayout(
      displayOrder(
        chartData.map((entry) => entry.label),
        reverseXAxis,
      ),
      valueAxisWidth,
    );

    return (
      <DashboardChartContainer onResize={axis.onResize}>
        <BarChart
          accessibilityLayer={false}
          barCategoryGap="24%"
          data={chartData}
          margin={{ top: 8, right: axis.angled ? 8 : 4, bottom: 0, left: Math.max(0, axis.overhang - valueAxisWidth) }}
        >
          <CartesianGrid {...chartGridProps} vertical={false} />

          <XAxis
            {...chartAxisProps}
            dataKey="label"
            height={axis.height}
            interval={axis.interval}
            reversed={Boolean(reverseXAxis)}
            tick={<TruncatedTick angled={axis.angled} />}
            type="category"
          />

          <YAxis
            {...chartAxisProps}
            allowDecimals={allowDecimals}
            domain={[(minimum: number) => Math.min(0, minimum), "auto"]}
            reversed={Boolean(reverseYAxis)}
            tickFormatter={(value) => formatValue(value, true)}
            type="number"
            width="auto"
          />

          <ChartTooltip currency={currency} cursor={chartBarCursor} />

          <Bar
            dataKey="value"
            fill={colors[0]}
            isAnimationActive={reducedMotion === false}
            maxBarSize={CHART_MAX_BAR_SIZE}
            radius={reverseYAxis ? [0, 0, 4, 4] : [4, 4, 0, 0]}
          >
            {chartData.map((entry, index) => (
              <Cell key={`cell-${index}`} {...chartPointAction(entry)} fill={entry.fill} />
            ))}
          </Bar>
        </BarChart>
      </DashboardChartContainer>
    );
  },
);
