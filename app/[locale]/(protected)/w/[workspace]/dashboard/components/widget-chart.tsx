"use client";

import type { ChipColor } from "@/constants/chip-colors";
import type { DiagramDataPoint, WidgetDisplayOptions } from "@/features/widget/widget.schema";
import type { ChartDataPoint } from "./chart.types";

import dynamic from "next/dynamic";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { Skeleton } from "@/components/ui/skeleton";
import { ChartColor, DisplayType, widgetUsesGroupColors } from "@/features/widget/widget.schema";
import {
  chipChartColor,
  getChartColors,
  getChartMatchedColors,
  getChartRankShades,
  getChartTextColors,
} from "@/constants/chart-colors";
import { widgetDataPointLabel } from "./widget-label";

const CHIP_TO_CHART_COLOR: Record<ChipColor, ChartColor> = {
  default: ChartColor.default1,
  secondary: ChartColor.secondary1,
  destructive: ChartColor.danger1,
  success: ChartColor.success1,
  warning: ChartColor.warning1,
  info: ChartColor.info1,
};

const RANK_SHADED_TYPES = new Set<DisplayType>([
  DisplayType.verticalBarChart,
  DisplayType.horizontalBarChart,
  DisplayType.verticalBarChartWithLabels,
  DisplayType.horizontalBarChartWithLabels,
  DisplayType.funnelChart,
  DisplayType.doughnutChart,
]);

function ChartLoading() {
  return <Skeleton className="size-full" />;
}

const VerticalBarChart = dynamic(
  () =>
    import("./vertical-bar-chart").then((mod) => ({
      default: mod.VerticalBarChart,
    })),
  { ssr: false, loading: ChartLoading },
);
const HorizontalBarChart = dynamic(
  () =>
    import("./horizontal-bar-chart").then((mod) => ({
      default: mod.HorizontalBarChart,
    })),
  { ssr: false, loading: ChartLoading },
);
const VerticalBarChartWithLabels = dynamic(
  () =>
    import("./vertical-bar-chart-with-labels").then((mod) => ({
      default: mod.VerticalBarChartWithLabels,
    })),
  { ssr: false, loading: ChartLoading },
);
const HorizontalBarChartWithLabels = dynamic(
  () =>
    import("./horizontal-bar-chart-with-labels").then((mod) => ({
      default: mod.HorizontalBarChartWithLabels,
    })),
  { ssr: false, loading: ChartLoading },
);
const AreaTimeChart = dynamic(() => import("./area-time-chart").then((mod) => ({ default: mod.AreaTimeChart })), {
  ssr: false,
  loading: ChartLoading,
});
const FunnelChart = dynamic(() => import("./funnel-chart").then((mod) => ({ default: mod.FunnelChart })), {
  ssr: false,
  loading: ChartLoading,
});
const DoughnutChart = dynamic(() => import("./doughnut-chart").then((mod) => ({ default: mod.DoughnutChart })), {
  ssr: false,
  loading: ChartLoading,
});
const RadarChartComponent = dynamic(
  () =>
    import("./radar-chart").then((mod) => ({
      default: mod.RadarChartComponent,
    })),
  { ssr: false, loading: ChartLoading },
);

type Props = {
  currency?: string | null;
  data: (DiagramDataPoint & {
    formattedValue?: string;
    axisLabel?: string;
    detail?: string;
    missing?: boolean;
    neutral?: boolean;
    onSelect?: () => void;
  })[];
  displayOptions?: WidgetDisplayOptions | null;
  integerValues?: boolean;
  shadeByRank?: boolean;
};

export const WidgetChart = observer(
  ({ data, displayOptions, currency, integerValues = false, shadeByRank = true }: Props) => {
    const t = useTranslations();
    const configuredBarColors = displayOptions?.barColors?.length ? displayOptions.barColors : [ChartColor.primary1];
    const accent = displayOptions?.palette === "accent";
    const displayType = displayOptions?.displayType ?? DisplayType.verticalBarChart;
    const useGroupColors = displayType !== DisplayType.radarChart && widgetUsesGroupColors(displayOptions);
    const chipColor = (color: ChipColor) => (accent ? CHIP_TO_CHART_COLOR[color] : chipChartColor(color));
    const chartColors = getChartColors();
    const chartTextColors = getChartTextColors();
    const singleColor = configuredBarColors.length === 1 && !(useGroupColors && data.some((item) => item.optionColor));
    const shades =
      shadeByRank && singleColor && RANK_SHADED_TYPES.has(displayType)
        ? (accent && displayType === DisplayType.doughnutChart ? getChartMatchedColors : getChartRankShades)(
            configuredBarColors[0],
            data.map((item) => item.value),
            data.map((item) => item.neutral === true),
          )
        : null;
    const chartData: ChartDataPoint[] = data.map((item, index) => {
      const fallbackKey = configuredBarColors[index % configuredBarColors.length] ?? ChartColor.primary1;
      const colorKey = useGroupColors && item.optionColor ? chipColor(item.optionColor) : fallbackKey;

      return {
        label: widgetDataPointLabel(item, t),
        value: item.value,
        formattedValue: item.formattedValue,
        axisLabel: item.axisLabel,
        detail: item.detail,
        missing: item.missing,
        onSelect: item.onSelect,
        fill: shades?.[index] ?? chartColors[colorKey],
        color: shades?.[index] ?? chartColors[colorKey],
        labelColor: chartTextColors[colorKey],
        strokeColor: chartColors[colorKey],
      };
    });
    const colors =
      useGroupColors || shades
        ? chartData.map((point) => point.color)
        : configuredBarColors.map((color) => chartColors[color]);
    const labelChartProps = {
      currency,
      chartData,
      colors,
      reverseXAxis: displayOptions?.reverseXAxis,
      reverseYAxis: displayOptions?.reverseYAxis,
    };
    const commonProps = { ...labelChartProps, allowDecimals: !integerValues };

    switch (displayType) {
      case DisplayType.areaChart:
        return (
          <AreaTimeChart
            {...commonProps}
            colors={configuredBarColors.map((color) => chartColors[color])}
            reverseYAxis={false}
            smoothLine={displayOptions?.smoothLine === true}
            strokeColors={configuredBarColors.map((color) => chartColors[color])}
          />
        );
      case DisplayType.funnelChart:
        return <FunnelChart chartData={chartData} />;
      case DisplayType.horizontalBarChart:
        return <HorizontalBarChart {...commonProps} />;
      case DisplayType.verticalBarChartWithLabels:
        return <VerticalBarChartWithLabels {...labelChartProps} />;
      case DisplayType.horizontalBarChartWithLabels:
        return <HorizontalBarChartWithLabels {...labelChartProps} />;
      case DisplayType.doughnutChart:
        return <DoughnutChart {...commonProps} showLegend={displayOptions?.showLegend !== false} />;
      case DisplayType.radarChart:
        return <RadarChartComponent {...commonProps} />;
      default:
        return <VerticalBarChart {...commonProps} />;
    }
  },
);
