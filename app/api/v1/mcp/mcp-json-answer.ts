const JSON_ANSWER_METHODS: ReadonlySet<unknown> = new Set(["initialize", "ping", "tools/list"]);

async function isSingleCallOf(methods: ReadonlySet<unknown>, request: Request): Promise<boolean> {
  if (request.method !== "POST") return false;
  try {
    const body: unknown = await request.clone().json();
    return typeof body === "object" && body !== null && "method" in body && methods.has(body.method);
  } catch {
    return false;
  }
}

function onlyResult(stream: string): string | null {
  const messages = stream.split("\n").filter((line) => line.startsWith("data:"));
  if (messages.length !== 1) return null;
  const message = messages[0].slice("data:".length).trim();
  try {
    const parsed: unknown = JSON.parse(message);
    return typeof parsed === "object" && parsed !== null && "result" in parsed ? message : null;
  } catch {
    return null;
  }
}

export async function withJsonAnswer(
  request: Request,
  handle: (request: Request) => Promise<Response>,
  methods: ReadonlySet<unknown> = JSON_ANSWER_METHODS,
): Promise<Response> {
  const quick = await isSingleCallOf(methods, request);
  const response = await handle(request);
  if (!quick || response.status !== 200 || !response.headers.get("content-type")?.startsWith("text/event-stream"))
    return response;

  const stream = await response.text();
  const result = onlyResult(stream);
  if (result === null) return new Response(stream, { status: response.status, headers: response.headers });

  const headers = new Headers(response.headers);
  for (const streamHeader of ["Connection", "X-Accel-Buffering"]) headers.delete(streamHeader);
  headers.set("Cache-Control", "no-cache");
  headers.set("Content-Type", "application/json");
  return new Response(result, { status: response.status, headers });
}
