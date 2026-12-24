type ErrorNode = { errors?: string[]; properties?: Record<string, ErrorNode>; items?: (ErrorNode | undefined)[] };

function isContainer(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

function follow(root: unknown, tokens: string[]): unknown {
  let current = root;
  for (const token of tokens) {
    if (!isContainer(current)) return undefined;
    current = current[token];
  }
  return current;
}

export function pathTokens(id: string): string[] {
  return id.match(/[^.[\]$]+/g) ?? [];
}

export function valueAt(form: object, id: string): unknown {
  return follow(form, pathTokens(id));
}

export function errorAt(error: unknown, id: string): string[] | undefined {
  let node = error as ErrorNode | undefined;
  for (const token of pathTokens(id))
    node = /^\d+$/.test(token) ? node?.items?.[Number(token)] : node?.properties?.[token];
  return node?.errors;
}

export function assignAt(form: object, id: string, value: unknown): { previousValue: unknown } | undefined {
  const tokens = pathTokens(id);
  const leaf = tokens.pop();
  const parent = follow(form, tokens);
  if (leaf === undefined || !isContainer(parent)) return undefined;

  const previousValue = parent[leaf];
  parent[leaf] = value;
  return { previousValue };
}
