export function menuAnchors(rows: readonly { anchorId?: string }[]) {
  return rows.flatMap((row) => row.anchorId ?? []).join(" ") || undefined;
}

export function findAnchorElement(id: string) {
  return (
    document.getElementById(id) ?? document.querySelector<HTMLElement>(`[data-menu-anchors~=${JSON.stringify(id)}]`)
  );
}
