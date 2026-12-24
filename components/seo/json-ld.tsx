type Props = {
  schema: Record<string, unknown> | Record<string, unknown>[];
};

const LINE_SEPARATOR = String.fromCharCode(0x2028);
const PARAGRAPH_SEPARATOR = String.fromCharCode(0x2029);

export function serializeJsonLd(schema: Props["schema"]): string {
  return JSON.stringify(schema)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replaceAll(LINE_SEPARATOR, "\\u2028")
    .replaceAll(PARAGRAPH_SEPARATOR, "\\u2029");
}

export function JsonLd({ schema }: Props) {
  return <script dangerouslySetInnerHTML={{ __html: serializeJsonLd(schema) }} type="application/ld+json" />;
}
