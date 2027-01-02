export type ColumnStep = "left" | "right";

function columnNeighbour({
  shown,
  columnId,
  step,
  pinned,
}: {
  shown: readonly string[];
  columnId: string;
  step: ColumnStep;
  pinned?: string;
}) {
  const place = shown.indexOf(columnId);
  if (place === -1 || columnId === pinned) return undefined;
  const neighbour = shown[place + (step === "left" ? -1 : 1)];
  return neighbour === pinned ? undefined : neighbour;
}

export function canStepColumn(options: Parameters<typeof columnNeighbour>[0]) {
  return columnNeighbour(options) !== undefined;
}

export function stepColumn({
  order,
  ...options
}: Parameters<typeof columnNeighbour>[0] & { order: readonly string[] }): string[] | undefined {
  const { columnId, step } = options;
  const neighbour = columnNeighbour(options);
  if (neighbour === undefined || !order.includes(neighbour)) return undefined;
  const others = order.filter((uid) => uid !== columnId);
  const place = others.indexOf(neighbour) + (step === "left" ? 0 : 1);
  return [...others.slice(0, place), columnId, ...others.slice(place)];
}
