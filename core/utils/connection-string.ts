const ALIASED_SSL_MODES = new Set(["prefer", "require", "verify-ca"]);

export function withExplicitSslMode(connectionString: string): string {
  let options: URLSearchParams;
  try {
    options = new URL(connectionString).searchParams;
  } catch {
    return connectionString;
  }
  const mode = options.get("sslmode");
  const asLibpq = options.get("uselibpqcompat") === "true";
  if (asLibpq || !mode || !ALIASED_SSL_MODES.has(mode)) return connectionString;

  const query = connectionString.indexOf("?");
  const address = connectionString.slice(0, query);
  return address + connectionString.slice(query).replace(/([?&]sslmode=)[^&#]*/gu, "$1verify-full");
}
