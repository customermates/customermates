import type { Data } from "@/core/validation/validation.utils";

import { z } from "zod";

import { FilterSchema, SortDescriptorSchema } from "@/core/base/base-get.schema";
import { GroupingSchema } from "@/core/base/grouping/grouping.schema";
import { ViewMode } from "@/core/base/base-query-builder";
import { zx } from "@/core/validation/validation.utils";

import { SurfaceKeySchema } from "./data-view-identity.schema";
import { CalendarViewConfigSchema } from "./calendar-view-config.schema";

export { SurfaceKeySchema, ViewKeySchema, type ViewKey } from "./data-view-identity.schema";

export const DATA_VIEW_PAGE_SIZES = [5, 10, 25, 100] as const;

export type DataViewPageSize = (typeof DATA_VIEW_PAGE_SIZES)[number];

export const DEFAULT_DATA_VIEW_PAGE_SIZE: DataViewPageSize = 25;

export const UNCONFIGURED_SURFACE_PAGE_SIZE: DataViewPageSize = 100;

export const DataViewPageSizeSchema = z.union([z.literal(5), z.literal(10), z.literal(25), z.literal(100)]);

function dropUndefinedKeys<T extends Record<string, unknown>>(value: T): T {
  const next: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) if (entry !== undefined) next[key] = entry;
  return next as T;
}

export function isPersistedColumnWidthKey(key: string, columnIds: ReadonlySet<string>) {
  return columnIds.has(key);
}

export const DataViewStateWireSchema = z
  .object({
    filters: z.array(FilterSchema),
    searchTerm: zx.nulFreeText().max(200),
    sortDescriptor: SortDescriptorSchema.nullable(),
    pageSize: DataViewPageSizeSchema,
    viewMode: z.enum(ViewMode),
    grouping: GroupingSchema.nullable(),
    columnOrder: z.array(z.string()),
    columnWidths: z.record(z.string(), z.number()),
    hiddenColumns: z.array(z.string()),
    calendar: CalendarViewConfigSchema.nullable(),
  })
  .partial()
  .strict();

export const DataViewStateSchema = DataViewStateWireSchema.transform(dropUndefinedKeys);

export type DataViewState = Data<typeof DataViewStateSchema>;

export const DATA_VIEW_STATE_FIELDS = [
  "filters",
  "searchTerm",
  "sortDescriptor",
  "pageSize",
  "viewMode",
  "grouping",
  "columnOrder",
  "columnWidths",
  "hiddenColumns",
  "calendar",
] as const satisfies readonly (keyof DataViewState)[];

export const DATA_VIEW_VISIBILITIES = ["private", "workspace", "roles"] as const;

export const DataViewVisibilitySchema = z.enum(DATA_VIEW_VISIBILITIES);
export type DataViewVisibility = Data<typeof DataViewVisibilitySchema>;

export const DataViewSharedBySchema = z.object({
  id: z.string(),
  name: z.string(),
  avatarUrl: z.string().nullable(),
});
export type DataViewSharedBy = Data<typeof DataViewSharedBySchema>;

export const DataViewChipDtoSchema = z.object({
  id: z.string(),
  name: z.string(),
  position: z.number().int(),
  state: DataViewStateSchema,
  visibility: DataViewVisibilitySchema.optional(),
  roleIds: z.array(z.string()).optional(),
  sharedBy: DataViewSharedBySchema.optional(),
  isPublic: z.boolean().optional().describe("The caller's own dashboard or list view has an active public link."),
});
export type DataViewChipDto = Data<typeof DataViewChipDtoSchema>;

export const DataViewDtoSchema = DataViewChipDtoSchema.extend({
  surfaceKey: SurfaceKeySchema,
});
export type DataViewDto = Data<typeof DataViewDtoSchema>;
