import type { SetupAnswer, SetupAnswerValue, SetupAnswers } from "@/features/workspace-setup/setup-answers.schema";
import type { SetupQuestion, SetupQuestionPart } from "@/features/workspace-setup/setup-interview";
import type { WorkspaceSetupStatusView, WorkspaceSetupView } from "@/ee/workspace-setup/workspace-setup-status";
import type { SetupFollowUpQuestion } from "@/ee/workspace-setup/workspace-setup.schema";

import { SETUP_CUSTOM_ANSWERS_MAX } from "@/features/workspace-setup/setup-answers.schema";
import { SETUP_QUESTION_PARTS, setupOptionVisible, setupPartVisible } from "@/features/workspace-setup/setup-interview";

type MultipleChoiceValue = Extract<SetupAnswerValue, { format: "multipleChoice" }>;

export function multipleChoiceAnswer(
  values: string[],
  custom: string[],
  onChange: (value: MultipleChoiceValue) => void,
) {
  const update = (next: { values?: string[]; custom?: string[] }) =>
    onChange({ format: "multipleChoice", values: next.values ?? values, custom: next.custom ?? custom });
  return {
    canAddCustom: custom.length < SETUP_CUSTOM_ANSWERS_MAX,
    toggle: (id: string, checked: boolean) =>
      update({ values: checked ? [...values, id] : values.filter((candidate) => candidate !== id) }),
    removeCustom: (entry: string) => update({ custom: custom.filter((candidate) => candidate !== entry) }),
    addCustom: (entry: string) => {
      if (!custom.some((candidate) => candidate.toLowerCase() === entry.toLowerCase()))
        update({ custom: [...custom, entry] });
    },
  };
}

export type SetupStage =
  | "unavailable"
  | "start"
  | "interview"
  | "followUps"
  | "planning"
  | "planFailed"
  | "plan"
  | "build";

export function unansweredFollowUps(setup: WorkspaceSetupView) {
  const { followUpQuestions, followUpAnswers } = setup.interview;
  return followUpQuestions.filter((question) => !followUpAnswers.some((answer) => answer.id === question.id));
}

export function resolveSetupStage(view: WorkspaceSetupStatusView | null): SetupStage {
  if (!view?.available) return "unavailable";
  const setup = view.setup;
  if (!setup) return "start";
  switch (setup.status) {
    case "interview":
      if (setup.interview.followUps === "completed" && unansweredFollowUps(setup).length > 0) return "followUps";
      return setup.plan.status === "failed" ? "planFailed" : "interview";
    case "planning":
      return "planning";
    case "planned":
      return "plan";
    case "completed":
    case "building":
    case "failed":
      return "build";
  }
}

export function partVisible(part: SetupQuestionPart, answers: SetupAnswers): boolean {
  return setupPartVisible(part.id, answers);
}

function defaultAnswerValue(part: SetupQuestionPart, answers: SetupAnswers = {}): SetupAnswerValue | null {
  switch (part.format) {
    case "multipleChoice":
      return {
        format: "multipleChoice",
        values: part.options
          .filter((option) => option.preselected && setupOptionVisible(option, answers))
          .map((option) => option.id),
        custom: [],
      };
    case "orderedList":
      return { format: "orderedList", items: [] };
    case "shortText":
      return { format: "shortText", value: "" };
    case "singleChoice": {
      const preselected = part.options.find((option) => option.preselected && setupOptionVisible(option, answers));
      return preselected ? { format: "singleChoice", value: preselected.id } : null;
    }
    case "rankedPick":
    case "range":
      return null;
  }
}

export function displayedAnswerValue(part: SetupQuestionPart, answers: SetupAnswers): SetupAnswerValue | null {
  return answers[part.id]?.value ?? defaultAnswerValue(part, answers);
}

export function sanitizeAnswerValue(value: SetupAnswerValue): SetupAnswerValue {
  switch (value.format) {
    case "orderedList":
      return {
        format: "orderedList",
        items: value.items
          .map((item) => ({ ...item, label: item.label.trim() }))
          .filter((item) => item.label.length > 0),
      };
    case "shortText":
      return { format: "shortText", value: value.value.trim() };
    default:
      return value;
  }
}

function answerIsEmpty(value: SetupAnswerValue | null): boolean {
  if (!value) return true;
  switch (value.format) {
    case "singleChoice":
    case "shortText":
      return value.value.trim().length === 0;
    case "orderedList":
      return !value.items.some((item) => item.label.trim().length > 0);
    case "rankedPick":
      return value.values.length === 0;
    case "multipleChoice":
      return value.values.length === 0 && value.custom.length === 0;
    case "range":
      return false;
  }
}

export function answerComplete(
  part: Pick<SetupQuestionPart, "format" | "optional">,
  value: SetupAnswerValue | null,
  { requireChoice = false }: { requireChoice?: boolean } = {},
): boolean {
  if (part.optional) return true;
  if (!value) return false;
  if (value.format === "multipleChoice" && !requireChoice) return true;
  return !answerIsEmpty(value);
}

export function missingParts(answers: SetupAnswers): string[] {
  return SETUP_QUESTION_PARTS.filter(
    (part) =>
      partVisible(part, answers) && !answerComplete(part, displayedAnswerValue(part, answers), { requireChoice: true }),
  ).map((part) => part.id);
}

export function answersPayload(answers: SetupAnswers): Partial<Record<string, SetupAnswerValue | null>> {
  const payload: Partial<Record<string, SetupAnswerValue | null>> = {};
  for (const part of SETUP_QUESTION_PARTS) {
    const value = partVisible(part, answers) ? displayedAnswerValue(part, answers) : null;
    if (!value || (part.optional && answerIsEmpty(value))) {
      if (answers[part.id]) payload[part.id] = null;
      continue;
    }
    payload[part.id] = sanitizeAnswerValue(value);
  }
  return payload;
}

export function givenAnswersPayload(answers: SetupAnswers): Partial<Record<string, SetupAnswerValue | null>> {
  const missing = new Set(missingParts(answers));
  return Object.fromEntries(
    Object.entries(answersPayload(answers)).filter(([id]) => answers[id] !== undefined && !missing.has(id)),
  );
}

export function firstOpenQuestionIndex(questions: readonly SetupQuestion[], answers: SetupAnswers): number {
  const missing = new Set(missingParts(answers));
  const open = questions.findIndex(
    ({ parts }) => parts.every((part) => !answers[part.id]) || parts.some((part) => missing.has(part.id)),
  );
  return open === -1 ? Math.max(questions.length - 1, 0) : open;
}

export function mergeServerAnswers(
  local: SetupAnswers,
  touched: ReadonlySet<string>,
  server: SetupAnswers,
): SetupAnswers {
  const confirmed: SetupAnswers = {};
  for (const [id, answer] of Object.entries(server))
    if (answer && answer.source === "user" && !touched.has(id)) confirmed[id] = answer;
  for (const id of touched) {
    const answer: SetupAnswer | undefined = local[id];
    if (answer) confirmed[id] = answer;
  }
  return confirmed;
}

function defaultFollowUpValue(question: SetupFollowUpQuestion): SetupAnswerValue | null {
  switch (question.format) {
    case "multipleChoice":
      return { format: "multipleChoice", values: [], custom: [] };
    case "orderedList":
      return { format: "orderedList", items: question.suggestions.map((label) => ({ label })) };
    case "shortText":
      return { format: "shortText", value: "" };
    case "singleChoice":
    case "rankedPick":
    case "range":
      return null;
  }
}

export function displayedFollowUpValue(
  question: SetupFollowUpQuestion,
  setup: WorkspaceSetupView,
  drafts: Readonly<Record<string, SetupAnswerValue>>,
): SetupAnswerValue | null {
  return (
    drafts[question.id] ??
    setup.interview.followUpAnswers.find((answer) => answer.id === question.id)?.value ??
    defaultFollowUpValue(question)
  );
}
