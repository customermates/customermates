const LONE_SURROGATE_SOURCE = "[\\uD800-\\uDBFF](?![\\uDC00-\\uDFFF])|(?<![\\uD800-\\uDBFF])[\\uDC00-\\uDFFF]";
const LONE_SURROGATE = new RegExp(LONE_SURROGATE_SOURCE, "g");
const ANY_LONE_SURROGATE = new RegExp(LONE_SURROGATE_SOURCE);
const REPLACEMENT = "�";

export function hasLoneSurrogate(text: string): boolean {
  return ANY_LONE_SURROGATE.test(text);
}

function endsInsidePair(text: string): boolean {
  const last = text.charCodeAt(text.length - 1);
  return last >= 0xd800 && last <= 0xdbff;
}

export function storableText(text: string): string {
  return text.replaceAll("\u0000", "").replace(LONE_SURROGATE, REPLACEMENT);
}

export function clipText(text: string, max: number): string {
  const clean = storableText(text);
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  return endsInsidePair(cut) ? cut.slice(0, -1) : cut;
}
