import { MIN_COLUMN_WIDTH } from "./data-table-resize";

export type DataTableColumnStyle = { align?: "end"; emphasis?: boolean; flexible?: boolean; minWidth?: number };

const FLEXIBLE_COLUMN_MIN_WIDTH = 160;

export const leastColumnWidth = (style?: DataTableColumnStyle) =>
  style?.minWidth ?? (style?.flexible ? FLEXIBLE_COLUMN_MIN_WIDTH : MIN_COLUMN_WIDTH);

export const fixedWidthStyle = (width: number) => ({
  width,
  minWidth: width,
  maxWidth: width,
});
