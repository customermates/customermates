import { z } from "zod";

import { resolveRequestOrigin } from "@/core/config/request-origin";
import { env } from "@/env";
import { errorReportingEnabled } from "@/core/errors/reporting-provider";
import { requestAddress } from "@/core/network/request-address";
import { safeErrorPath, safeIdentifier, scrubErrorText } from "@/core/observability/error-text";
import { publishServerError } from "@/core/observability/publish-error";
import { MINUTE_MS } from "@/core/utils/date";
import { requestErrorContext } from "@/features/auth/request-context";

export const runtime = "nodejs";

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const frameSchema = z.object({
  file: z.string().max(1000),
  function: z.string().max(200).optional(),
  line: z.number().int().positive().optional(),
  column: z.number().int().nonnegative().optional(),
});
const causeSchema = z.object({
  name: z.string().max(100),
  message: z.string().max(2000),
  frames: z.array(frameSchema).max(3),
});
const reportSchema = z.object({
  kind: z.literal("application-error"),
  id,
  buildId: id,
  release: z
    .string()
    .regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/)
    .optional(),
  timestamp: z
    .number()
    .finite()
    .refine((time) => time > Date.now() / 1000 - 7 * 86400 && time < Date.now() / 1000 + 300),
  level: z.enum(["error", "warning", "info"]),
  source: z.literal("browser"),
  name: z.string().max(100),
  message: z.string().max(2000),
  path: z.string().max(500).optional(),
  digest: id.optional(),
  frames: z.array(frameSchema).max(30),
  causes: z.array(causeSchema).max(3).optional(),
  tags: z
    .record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/), z.string().max(200))
    .refine((tags) => Object.keys(tags).length <= 20)
    .optional(),
});

function scrubFrame(frame: z.infer<typeof frameSchema>) {
  return {
    ...frame,
    file: scrubErrorText(frame.file, 1000),
    function: frame.function ? scrubErrorText(frame.function, 200) : undefined,
  };
}

const REPORTS_PER_VISITOR = 10;
const REPORTS_WITHOUT_ADDRESS = 30;
const UNKNOWN_ADDRESS = "unknown";

const admissions = new Map<string, { until: number; count: number }>();

export async function POST(request: Request): Promise<Response> {
  if (!errorReportingEnabled()) return new Response(null, { status: 404 });
  const origin = request.headers.get("origin");
  const host = request.headers.get("host") ?? new URL(request.url).host;
  if (
    !origin ||
    resolveRequestOrigin(origin, env.AUTH_ALLOWED_HOSTS, env.BASE_URL) !== origin ||
    new URL(origin).host !== host
  )
    return new Response(null, { status: 403 });
  if (!request.headers.get("content-type")?.startsWith("application/json")) return new Response(null, { status: 415 });

  const address = requestAddress(request);
  const visitor = address ?? UNKNOWN_ADDRESS;
  const limit = address ? REPORTS_PER_VISITOR : REPORTS_WITHOUT_ADDRESS;
  const now = Date.now();
  for (const [key, admission] of admissions) if (admission.until <= now) admissions.delete(key);
  const admission = admissions.get(visitor) ?? {
    until: now + MINUTE_MS,
    count: 0,
  };
  if (admission.count >= limit || (!admissions.has(visitor) && admissions.size >= 1000))
    return new Response(null, { status: 429 });
  admission.count++;
  admissions.set(visitor, admission);

  const reader = request.body?.getReader();
  if (!reader) return new Response(null, { status: 400 });
  let bytes = 0;
  const chunks: Uint8Array[] = [];
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    bytes += chunk.value.byteLength;
    if (bytes > 40_000) {
      await reader.cancel();
      return new Response(null, { status: 413 });
    }
    chunks.push(chunk.value);
  }
  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return new Response(null, { status: 400 });
  }
  const parsed = reportSchema.safeParse(payload);
  if (!parsed.success) return new Response(null, { status: 400 });
  const report = parsed.data;
  const context = await requestErrorContext(request.headers, safeErrorPath(report.path));
  publishServerError({
    ...report,
    timestamp: Date.now() / 1000,
    name: scrubErrorText(report.name, 100),
    message: scrubErrorText(report.message),
    path: safeErrorPath(report.path),
    tags: report.tags
      ? Object.fromEntries(Object.entries(report.tags).map(([key, value]) => [key, scrubErrorText(value, 200)]))
      : undefined,
    tenant: context.user
      ? {
          userId: safeIdentifier(context.user.id),
          companyId: safeIdentifier(context.tags?.companyId),
        }
      : undefined,
    frames: report.frames.map(scrubFrame),
    causes: report.causes?.map((cause) => ({
      name: scrubErrorText(cause.name, 100),
      message: scrubErrorText(cause.message),
      frames: cause.frames.map(scrubFrame),
    })),
  });
  return new Response(null, { status: 202 });
}
