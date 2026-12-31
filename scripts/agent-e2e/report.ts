import { AGENT_MICROCENTS_PER_USD } from "@/core/commercial/agent-credits";
import { AGENT_ANSWER_MODE_STANDARD_BY_USAGE } from "@/ee/agent-chat/agent-answer-mode";
import { AGENT_RESERVATION_ROUNDS_AHEAD, agentRoundWorstCaseMicrocents } from "@/ee/agent-chat/agent-budget-policy";
import { AGENT_MODELS } from "@/ee/agent-chat/model-catalog";

export type CaseRow = {
  id: string;
  pass: boolean;
  reason: string;
  model: string;
  costMicrocents: number;
  rounds: number;
  firstOutputMs: number | null;
  firstTextMs: number | null;
  totalMs: number;
};

type AnswerModeExpectation = { modelId: string; answerMode: string | null };

const MIN_CASE_RESERVE_USD = 0.03;

export const FALLBACK_FIXTURE_CREDITS = 12;

export function microcentsToUsd(microcents: number) {
  return microcents / AGENT_MICROCENTS_PER_USD;
}

export function usdToMicrocents(usd: number) {
  return Math.round(usd * AGENT_MICROCENTS_PER_USD);
}

export function nextCaseReserveMicrocents(rows: readonly CaseRow[]) {
  const largest = Math.max(0, ...rows.map((row) => row.costMicrocents));
  return Math.max(usdToMicrocents(MIN_CASE_RESERVE_USD), Math.ceil(largest * 1.5));
}

export function advancedOpeningReserveMicrocents() {
  return agentRoundWorstCaseMicrocents(AGENT_MODELS.chatAdvanced) * AGENT_RESERVATION_ROUNDS_AHEAD;
}

export function openingReserveMicrocents(flags: { advanced: boolean; expectFallback: boolean }) {
  return flags.advanced && !flags.expectFallback ? advancedOpeningReserveMicrocents() : 0;
}

export function admitsNextCase(
  spentMicrocents: number,
  capMicrocents: number,
  rows: readonly CaseRow[],
  openingReserve = 0,
) {
  return spentMicrocents + Math.max(nextCaseReserveMicrocents(rows), openingReserve) <= capMicrocents;
}

export function expectedAnswerMode(flags: { advanced: boolean; expectFallback: boolean }): AnswerModeExpectation {
  if (flags.advanced && !flags.expectFallback) return { modelId: AGENT_MODELS.chatAdvanced.modelId, answerMode: null };
  return {
    modelId: AGENT_MODELS.chat.modelId,
    answerMode: flags.expectFallback ? AGENT_ANSWER_MODE_STANDARD_BY_USAGE : null,
  };
}

export function answerModeFailure(
  observed: { modelSpecs: readonly string[]; answerMode: string | null },
  expected: AnswerModeExpectation,
): string | null {
  const models = [...new Set(observed.modelSpecs)];
  if (models.length !== 1 || models[0] !== expected.modelId)
    return `expected the turn on ${expected.modelId}; it ran on ${models.join(", ") || "no recorded model"}`;
  if (observed.answerMode !== expected.answerMode)
    return `expected answer mode ${expected.answerMode ?? "unset"}; the response said ${observed.answerMode ?? "unset"}`;
  return null;
}

const ms = (value: number | null) => (value === null ? "-" : String(value));

export function renderTable(rows: readonly CaseRow[]) {
  const header = [
    "case",
    "result",
    "reason",
    "model",
    "cost USD",
    "rounds",
    "first output ms",
    "first text ms",
    "total ms",
  ];
  const body = rows.map((row) => [
    row.id,
    row.pass ? "pass" : "FAIL",
    row.reason.replace(/\s+/g, " ").slice(0, 70),
    row.model,
    microcentsToUsd(row.costMicrocents).toFixed(4),
    String(row.rounds),
    ms(row.firstOutputMs),
    ms(row.firstTextMs),
    String(row.totalMs),
  ]);
  const widths = header.map((title, column) => Math.max(title.length, ...body.map((cells) => cells[column].length)));
  const line = (cells: readonly string[]) => `| ${cells.map((cell, column) => cell.padEnd(widths[column])).join(" | ")} |`;
  return [line(header), `|${widths.map((width) => "-".repeat(width + 2)).join("|")}|`, ...body.map(line)].join("\n");
}

export function renderSummary(rows: readonly CaseRow[], totalMicrocents: number, skipped: readonly string[]) {
  const passed = rows.filter((row) => row.pass).length;
  const lines = [`${passed}/${rows.length} passed, total cost US$${microcentsToUsd(totalMicrocents).toFixed(4)}`];
  if (skipped.length) lines.push(`not run (spend cap): ${skipped.join(", ")}`);
  return lines.join("\n");
}
