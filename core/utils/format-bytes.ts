const UNIT_PREFIXES = ["", "K", "M", "G", "T"];

type FormatNumber = (value: number, options?: { maximumFractionDigits?: number }) => string;

function byteSymbol(locale: string): string {
  const symbol = new Intl.NumberFormat(locale, { style: "unit", unit: "byte", unitDisplay: "narrow" })
    .formatToParts(0)
    .find((part) => part.type === "unit")?.value;
  return symbol?.length === 1 ? symbol : "B";
}

export function fileSizeLabel(
  bytes: number,
  locale: string,
  formatNumber: FormatNumber = (value, options) => new Intl.NumberFormat(locale, options).format(value),
): string {
  let value = Number.isFinite(bytes) ? Math.max(0, bytes) : 0;
  let unit = 0;
  while (value >= 1024 && unit < UNIT_PREFIXES.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const rounded = unit === 0 || value >= 100 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${formatNumber(rounded, { maximumFractionDigits: 1 })} ${UNIT_PREFIXES[unit]}${byteSymbol(locale)}`;
}
