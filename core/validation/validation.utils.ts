import type { SerializedInteractorFailure } from "./interactor-outcome";

import { z } from "zod";

import { isWorkspaceChangedCode, markWorkspaceChanged } from "@/core/errors/workspace-changed";

import { acceptedCheckbox, nonBlankText, refuseNulCharacter, singleLine, singleLineText } from "./field-schemas";
import { CustomErrorCode } from "./validation.types";
import { passwordProblem } from "./password-policy";

export type {
  InteractorFailure,
  InteractorFailureKind,
  InteractorOutcome,
  InteractorResult,
  SerializedInteractorFailure,
  Validated,
} from "./interactor-outcome";
export {
  createZodError,
  interactorFailureCodes,
  interactorFailureKind,
  InteractorFailureKindSchema,
  interactorFailureStatus,
  isInteractorFailure,
  isRetryableFailure,
  SerializedInteractorFailureSchema,
  serializeInteractorFailure,
  unwrapValidated,
} from "./interactor-outcome";

export type Data<T> = T extends z.ZodSchema<infer U> ? U : never;

export function serializedFailureErrorTree(failure: SerializedInteractorFailure) {
  const tree = z.treeifyError(
    new z.ZodError(
      failure.issues.map(({ path, message }) => ({
        code: "custom" as const,
        path,
        message,
      })),
    ),
  );
  return failure.issues.some((issue) => isWorkspaceChangedCode(issue.customCode)) ? markWorkspaceChanged(tree) : tree;
}

function inferHttpsForBareHost(val: unknown) {
  if (typeof val !== "string") return val;
  const trimmed = val.trim();
  if (!trimmed || /^[/\\]/.test(trimmed) || trimmed.includes("://") || /^(mailto|tel):/i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function secureUrlSchema() {
  return z.preprocess(inferHttpsForBareHost, z.url({ protocol: /^(https?|mailto|tel)$/ }));
}

function nulFreeText() {
  return z.string().superRefine(refuseNulCharacter);
}

export { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "./password-policy";

function passwordSchema() {
  return z.string().superRefine((password, ctx) => {
    const problem = passwordProblem(password);
    if (!problem) return;
    ctx.addIssue({
      code: "custom",
      params: { error: problem === "invalid" ? CustomErrorCode.passwordInvalid : CustomErrorCode.passwordGuessable },
    });
  });
}

export const zx = {
  acceptedCheckbox,
  nonBlankText,
  nulFreeText,
  password: passwordSchema,
  secureUrl: secureUrlSchema,
  singleLine,
  singleLineText,
};
