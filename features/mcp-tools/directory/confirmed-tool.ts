import { z } from "zod";

import type { McpTool, McpToolResult } from "../mcp-tool";

import { getAuthService, getUserService } from "@/core/di";
import { resolveActiveTenantUser } from "@/core/decorators/resolve-tenant-user";
import { env } from "@/env";

import { mcpMessageFailure, toonResult } from "../utils";
import {
  checkConfirmationToken,
  confirmationTokenExpiresAt,
  confirmationTokenId,
  issueConfirmationToken,
  type ConfirmationSubject,
} from "./confirmation-token";

export const CONFIRMATION_TOKEN_ARGUMENT = "confirmationToken";

export const ConfirmationTokenSchema = z
  .string()
  .min(1)
  .max(200)
  .optional()
  .describe(
    "Only for a held action: the token returned with its preview. It is valid once, for 15 minutes, for the same user and workspace and for exactly the arguments that were previewed.",
  );

export type ConfirmationHold<I> = {
  holds: (input: I) => boolean | Promise<boolean>;
  preview: (input: I) => Promise<Record<string, unknown>> | Record<string, unknown>;
  resultFields?: (input: I) => Promise<Record<string, unknown>> | Record<string, unknown>;
};

type Input = Record<string, unknown>;

function withoutToken(input: Input): Input {
  return Object.fromEntries(Object.entries(input).filter(([key]) => key !== CONFIRMATION_TOKEN_ARGUMENT));
}

async function subjectFor(tool: string, args: Input): Promise<ConfirmationSubject> {
  const user = await resolveActiveTenantUser(() => getUserService().getActiveTenantUserOrThrow());
  return { tool, userId: user.id, companyId: user.companyId, args };
}

function extendedInputSchema(tool: McpTool): z.ZodType {
  if (!(tool.inputSchema instanceof z.ZodObject))
    throw new Error(`${tool.name} needs an object input schema to take a confirmation token`);
  return tool.inputSchema.safeExtend({ [CONFIRMATION_TOKEN_ARGUMENT]: ConfirmationTokenSchema });
}

function outputSchemaWithConfirmation(schema: z.ZodType | undefined): z.ZodType | undefined {
  if (!(schema instanceof z.ZodObject)) return schema;
  const loose = schema.loose();
  return schema.description ? loose.describe(schema.description) : loose;
}

export function withConfirmation<I extends Input>(
  tool: McpTool,
  hold: ConfirmationHold<I>,
  options: { description: string; inputSchema?: z.ZodType },
): McpTool {
  const execute = tool.execute as (...values: unknown[]) => Promise<McpToolResult> | McpToolResult;
  return {
    ...tool,
    description: `${tool.description} ${options.description}`,
    inputSchema: options.inputSchema ?? extendedInputSchema(tool),
    outputSchema: outputSchemaWithConfirmation(tool.outputSchema),
    execute: async (...values: unknown[]): Promise<McpToolResult> => {
      const [raw, ...rest] = values;
      const input = (raw && typeof raw === "object" ? raw : {}) as Input;
      const args = withoutToken(input);
      if (!(await hold.holds(args as I))) return execute(args, ...rest);

      const subject = await subjectFor(tool.name, args);
      const token = input[CONFIRMATION_TOKEN_ARGUMENT];
      if (typeof token !== "string" || token.length === 0) {
        const preview = await hold.preview(args as I);
        const issued = issueConfirmationToken(env.BETTER_AUTH_SECRET, subject);
        return toonResult({
          ...((await hold.resultFields?.(args as I)) ?? {}),
          confirmationRequired: true,
          changed: false,
          preview,
          confirmationToken: issued.token,
          confirmationExpiresAt: issued.expiresAt.toISOString(),
          note: "Nothing was changed. Show this preview to the user; once they agree, repeat the identical request with confirmationToken.",
        });
      }

      const check = checkConfirmationToken(env.BETTER_AUTH_SECRET, subject, token);
      if (check === "valid") {
        const expiresAt = confirmationTokenExpiresAt(token);
        if (expiresAt && (await getAuthService().consumeMcpConfirmationToken(confirmationTokenId(token), expiresAt)))
          return execute(args, ...rest);
      }
      const reason =
        check === "valid"
          ? "has already been used"
          : check === "expired"
            ? "has expired"
            : "does not belong to this user, workspace and these exact arguments";
      return mcpMessageFailure(
        `The confirmationToken ${reason}, so nothing was changed. Repeat the request without confirmationToken to get a new preview.`,
        [CONFIRMATION_TOKEN_ARGUMENT],
      );
    },
  };
}
