type DocWithOpenApi = {
  data: {
    _openapi?: unknown;
  };
};

export function getDocMethod(doc: DocWithOpenApi): string | undefined {
  const openApi = doc.data._openapi;
  if (!openApi || typeof openApi !== "object") return undefined;
  if ("webhook" in openApi && openApi.webhook === true) return "WEBHOOK";
  return "method" in openApi && typeof openApi.method === "string" ? openApi.method.toUpperCase() : undefined;
}

export function getDocMethodColor(method: string | undefined) {
  switch (method?.toUpperCase()) {
    case "GET":
      return "success";
    case "POST":
      return "secondary";
    case "PUT":
    case "PATCH":
      return "warning";
    case "DELETE":
      return "destructive";
    default:
      return "secondary";
  }
}
