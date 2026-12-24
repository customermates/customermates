export type DataViewAdd =
  | { addLabel: string; onAdd: (() => void) | undefined }
  | { addLabel?: undefined; onAdd?: undefined };
