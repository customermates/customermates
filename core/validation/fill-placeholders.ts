const wordsOf = (value: unknown) => (Array.isArray(value) ? value.join(", ") : String(value ?? ""));

export function fillPlaceholders(text: string, values: Readonly<Record<string, unknown>>): string {
  return text.replaceAll(/\{([^{}]+)\}/gu, (placeholder, name: string) =>
    Object.hasOwn(values, name) ? wordsOf(values[name]) : placeholder,
  );
}
