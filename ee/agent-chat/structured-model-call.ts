import type { AgentModelEntry } from "./model-catalog";
import type { AgentRetrievalCharge } from "./agent-usage.service";

import { generateText, NoObjectGeneratedError, NoOutputGeneratedError, Output } from "ai";
import { z } from "zod";

import {
  AGENT_MIN_BYTES_PER_PROVIDER_TOKEN,
  AGENT_PROVIDER_FRAMING_OVERHEAD_TOKENS,
  agentModelAlwaysThinks,
} from "./agent-model";
import { getStructuredCallProviderOptions } from "./agent-provider-options";
import { readAgentProviderCharge } from "./gateway-cost";
import { computeCostMicrocents } from "./model-pricing";

const TIMEOUT_MS = 90_000;

function promptTokens(system: string, prompt: string) {
  return (
    Math.ceil(Buffer.byteLength(system + prompt, "utf8") / AGENT_MIN_BYTES_PER_PROVIDER_TOKEN) +
    AGENT_PROVIDER_FRAMING_OVERHEAD_TOKENS
  );
}

function estimatedCharge(model: AgentModelEntry, inputTokens: number, outputTokens: number): AgentRetrievalCharge {
  return {
    model: model.modelId,
    inputTokens,
    costMicrocents: computeCostMicrocents(
      model.modelId,
      { inputTokens, outputTokens, cacheReadTokens: 0, cacheWriteTokens: 0 },
      model.servingProvider,
      model.inferenceRegion,
    ),
    costSource: "estimated",
  };
}

const GATEWAY_REJECTIONS = new Set([
  "GatewayAuthenticationError",
  "GatewayForbiddenError",
  "GatewayInvalidRequestError",
  "GatewayModelNotFoundError",
  "GatewayNotFoundError",
  "GatewayRateLimitError",
]);

function rejectedBeforeGeneration(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (GATEWAY_REJECTIONS.has(error.name)) return true;
  const status = "statusCode" in error ? error.statusCode : null;
  return typeof status === "number" && status >= 400 && status < 500 && status !== 408;
}

function schemaCompilationRejected(error: unknown): boolean {
  return (
    error instanceof Error &&
    "statusCode" in error &&
    error.statusCode === 400 &&
    /compiled grammar is too large|schema is too complex for compilation/i.test(error.message)
  );
}

const PROVIDER_WIDE_REJECTIONS = new Set([
  "GatewayAuthenticationError",
  "GatewayForbiddenError",
  "GatewayModelNotFoundError",
  "GatewayNotFoundError",
  "GatewayRateLimitError",
]);
const PROVIDER_WIDE_STATUSES = new Set([401, 403, 404, 429]);

type StructuredCallFailureScope = "request" | "provider";

function failureScope(error: unknown): StructuredCallFailureScope {
  if (NoObjectGeneratedError.isInstance(error)) return "request";
  if (!(error instanceof Error)) return "provider";
  if (error.name === "TimeoutError" || error.name === "GatewayInvalidRequestError") return "request";
  if (PROVIDER_WIDE_REJECTIONS.has(error.name)) return "provider";
  const status = "statusCode" in error ? error.statusCode : null;
  return typeof status === "number" && status >= 400 && status < 500 && !PROVIDER_WIDE_STATUSES.has(status)
    ? "request"
    : "provider";
}

function callFailure(label: string, model: string, error: unknown): string {
  const name = error instanceof Error ? error.name : typeof error;
  const status =
    typeof error === "object" && error !== null && "statusCode" in error && typeof error.statusCode === "number"
      ? ` HTTP ${error.statusCode}`
      : "";
  const finish =
    NoObjectGeneratedError.isInstance(error) && error.finishReason ? `, finish reason ${error.finishReason}` : "";
  return `${label} model call to ${model} failed: ${name}${status}${finish}.`;
}

export const STRUCTURED_OUTPUT_MAX_UNION_TYPES = 16;
const STRUCTURED_OUTPUT_REASONING = "none";

function structuredCallReasoning(model: AgentModelEntry) {
  return agentModelAlwaysThinks(model.modelId) && model.reasoningEffort
    ? model.reasoningEffort
    : STRUCTURED_OUTPUT_REASONING;
}

export function structuredOutputUnionTypes(schema: z.ZodType): number {
  let unions = 0;
  const pending: unknown[] = [z.toJSONSchema(schema, { io: "input" })];
  while (pending.length) {
    const node = pending.pop();
    if (!node || typeof node !== "object") continue;
    if (!Array.isArray(node) && ("anyOf" in node || "oneOf" in node || ("type" in node && Array.isArray(node.type))))
      unions += 1;
    pending.push(...Object.values(node));
  }
  return unions;
}

const REJECTION_ISSUES = 12;

function issueLines(issues: unknown): string[] {
  if (!Array.isArray(issues)) return [];
  return issues.slice(0, REJECTION_ISSUES).flatMap((issue: unknown) => {
    if (!issue || typeof issue !== "object" || !("message" in issue)) return [];
    const path = "path" in issue && Array.isArray(issue.path) ? issue.path.map(String).join(".") : "";
    return [`${path || "(root)"}: ${String(issue.message)}`];
  });
}

function causeIssues(cause: unknown): string[] {
  const nested = cause instanceof Error && "cause" in cause ? cause.cause : null;
  return issueLines(nested && typeof nested === "object" && "issues" in nested ? nested.issues : null);
}

export function salvageArrayElements(text: string): unknown[] | undefined {
  if (!text.startsWith("[")) return undefined;
  const elements: unknown[] = [];
  let depth = 0;
  let start = -1;
  let quoted = false;
  let escaped = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') quoted = false;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === "{" || char === "[") {
      if (depth === 1 && start < 0) start = index;
      depth += 1;
    } else if (char === "}" || char === "]") {
      if (depth === 1 && char === "}") continue;
      depth -= 1;
      if (depth === 0) break;
      if (depth === 1 && start >= 0) {
        try {
          elements.push(JSON.parse(text.slice(start, index + 1)));
        } catch {}
        start = -1;
      }
    }
  }
  return elements.length ? elements : undefined;
}

function decodeEmbeddedJson(value: unknown, salvage: boolean): unknown {
  if (typeof value === "string") {
    const text = value.trim();
    if (!/^[[{]/u.test(text)) return value;
    try {
      return decodeEmbeddedJson(JSON.parse(text), salvage);
    } catch {
      const salvaged = salvage ? salvageArrayElements(text) : undefined;
      return salvaged ? decodeEmbeddedJson(salvaged, salvage) : value;
    }
  }
  if (Array.isArray(value)) return value.map((entry) => decodeEmbeddedJson(entry, salvage));
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, decodeEmbeddedJson(entry, salvage)]));

  return value;
}

function parsedText(text: string, salvage: boolean): unknown {
  try {
    return decodeEmbeddedJson(JSON.parse(text), salvage);
  } catch {
    return undefined;
  }
}

type UnconstrainedOutput<T> = { output: T } | { rejection: string } | null;

export function readUnconstrainedOutput<T>(
  error: unknown,
  schema: z.ZodType<T>,
  salvageArrays = false,
): UnconstrainedOutput<T> {
  if (!NoObjectGeneratedError.isInstance(error)) return null;
  if (error.finishReason === "length")
    return { rejection: "The answer was cut off at the output limit; keep it shorter." };
  try {
    const parsed = schema.safeParse(JSON.parse(error.text ?? ""));
    if (parsed.success) return { output: parsed.data };
  } catch {}
  const decoded = error.text ? parsedText(error.text, salvageArrays) : undefined;
  if (decoded === undefined) {
    const issues = causeIssues(error.cause);
    return {
      rejection: issues.length
        ? `The answer did not match the required structure: ${issues.join("; ")}.`
        : "The answer was not valid JSON of the required structure.",
    };
  }
  const parsed = schema.safeParse(decoded);
  if (parsed.success) return { output: parsed.data };
  return {
    rejection: `The answer did not match the required structure: ${issueLines(parsed.error.issues).join("; ")}.`,
  };
}

type GeneratedAnswer = Pick<
  ConstructorParameters<typeof NoObjectGeneratedError>[0],
  "text" | "response" | "usage" | "finishReason"
>;

function unusableAnswer(message: string, answer: GeneratedAnswer): NoObjectGeneratedError {
  return new NoObjectGeneratedError({
    message,
    text: answer.text,
    response: answer.response,
    usage: answer.usage,
    finishReason: answer.finishReason,
  });
}

function constrainedOutput<T>(answer: GeneratedAnswer & { readonly output: T }): T {
  try {
    return answer.output;
  } catch (error) {
    if (!NoOutputGeneratedError.isInstance(error)) throw error;
    throw unusableAnswer("The answer ended without output.", answer);
  }
}

function schemaPrompt(system: string, schema: z.ZodType): string {
  return `${system}\n\nReturn only a JSON value matching this JSON Schema, without Markdown fences or commentary:\n${JSON.stringify(z.toJSONSchema(schema, { io: "input" }))}`;
}

export function structuredCallWorstCaseMicrocents(
  model: AgentModelEntry,
  system: string,
  prompt: string,
  fallbackSchema?: z.ZodType,
): number {
  const longestSystem = fallbackSchema ? schemaPrompt(system, structuredWireSchema(fallbackSchema).wire) : system;
  return estimatedCharge(model, promptTokens(longestSystem, prompt), model.maxOutputTokens).costMicrocents;
}

function hasObjectRoot(schema: z.ZodType): boolean {
  try {
    return z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }).type === "object";
  } catch {
    return true;
  }
}

export function structuredWireSchema<T>(schema: z.ZodType<T>): {
  wire: z.ZodType<unknown>;
  unwrap: (value: unknown) => T;
} {
  if (hasObjectRoot(schema)) return { wire: schema, unwrap: (value) => value as T };
  return { wire: z.object({ value: schema }), unwrap: (value) => (value as { value: T }).value };
}

export async function generateStructuredObject<T>(args: {
  label: string;
  model: AgentModelEntry;
  schema: z.ZodType<T>;
  system: string;
  prompt: string;
  timeoutMs?: number;
  salvageArrays?: boolean;
  retrySchemaCompilation?: boolean;
}): Promise<{
  output: T | null;
  charge: AgentRetrievalCharge | null;
  failure?: string;
  failureScope?: StructuredCallFailureScope;
  rejection?: string;
}> {
  let inputTokens = promptTokens(args.system, args.prompt);
  const { wire, unwrap } = structuredWireSchema(args.schema);
  try {
    const options = {
      model: args.model.modelId,
      system: args.system,
      prompt: args.prompt,
      maxOutputTokens: args.model.maxOutputTokens,
      reasoning: structuredCallReasoning(args.model),
      maxRetries: 0,
      abortSignal: AbortSignal.timeout(args.timeoutMs ?? args.model.timeoutMs ?? TIMEOUT_MS),
      providerOptions: getStructuredCallProviderOptions(args.model.servingProvider, args.model.inferenceRegion),
    } as const;
    let result: { usage: { inputTokens?: number; outputTokens?: number }; providerMetadata?: unknown };
    let output: T;
    try {
      const constrained = await generateText({ ...options, output: Output.object({ schema: wire }) });
      result = constrained;
      output = unwrap(constrainedOutput(constrained));
    } catch (error) {
      if (!args.retrySchemaCompilation || !schemaCompilationRejected(error)) throw error;
      const system = schemaPrompt(args.system, wire);
      inputTokens = promptTokens(system, args.prompt);
      const unconstrained = await generateText({ ...options, system });
      const invalid = unusableAnswer("The answer did not match the required structure.", unconstrained);
      const decoded = readUnconstrainedOutput(invalid, wire, args.salvageArrays);
      if (!decoded || !("output" in decoded)) throw invalid;
      result = unconstrained;
      output = unwrap(decoded.output);
    }
    const usage = result.usage;
    const reading = readAgentProviderCharge(result.providerMetadata, args.model.servingProvider);
    const charge: AgentRetrievalCharge =
      reading.outcome === "unreadable"
        ? estimatedCharge(
            args.model,
            usage.inputTokens ?? inputTokens,
            usage.outputTokens ?? args.model.maxOutputTokens,
          )
        : {
            model: args.model.modelId,
            inputTokens: usage.inputTokens ?? inputTokens,
            costMicrocents: reading.outcome === "measured" ? reading.charge.costMicrocents : 0,
            costSource: "measured",
          };
    return { output, charge };
  } catch (error) {
    const failure = callFailure(args.label, args.model.modelId, error);
    const scope = failureScope(error);
    if (rejectedBeforeGeneration(error)) return { output: null, charge: null, failure, failureScope: scope };
    const usage = NoObjectGeneratedError.isInstance(error) ? error.usage : undefined;
    const unconstrained = readUnconstrainedOutput(error, wire, args.salvageArrays);
    if (unconstrained && "output" in unconstrained) {
      return {
        output: unwrap(unconstrained.output),
        charge: estimatedCharge(
          args.model,
          usage?.inputTokens ?? inputTokens,
          usage?.outputTokens ?? args.model.maxOutputTokens,
        ),
      };
    }
    const rejection = unconstrained?.rejection;
    return {
      output: null,
      failure,
      failureScope: scope,
      ...(rejection ? { rejection } : {}),
      charge: estimatedCharge(
        args.model,
        usage?.inputTokens ?? inputTokens,
        usage?.outputTokens ?? args.model.maxOutputTokens,
      ),
    };
  }
}
