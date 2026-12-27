export function isPhoneRequest(headers: Pick<Headers, "get">): boolean {
  const hint = headers.get("sec-ch-ua-mobile");
  if (hint) return hint === "?1";
  const userAgent = headers.get("user-agent") ?? "";
  return userAgent.includes("Mobile") && !/iPad|Tablet/u.test(userAgent);
}
