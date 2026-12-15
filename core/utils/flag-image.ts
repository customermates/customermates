export function flagImageSrc(countryCode: string): string {
  return `/images/flags/${countryCode.toLowerCase()}.svg`;
}
