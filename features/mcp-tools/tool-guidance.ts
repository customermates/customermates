import { AUTOMATION_TOOL_GUIDANCE } from "./tool-guidance/automation";
import { DIRECTORY_MESSAGING_TOOL_GUIDANCE, MESSAGING_TOOL_GUIDANCE } from "./tool-guidance/messaging";
import { RECORD_DATA_TOOL_GUIDANCE } from "./tool-guidance/record-data";
import { RECORDS_TOOL_GUIDANCE } from "./tool-guidance/records";
import { SOCIAL_TOOL_GUIDANCE } from "./tool-guidance/social";
import { DIRECTORY_WORKSPACE_TOOL_GUIDANCE, WORKSPACE_TOOL_GUIDANCE } from "./tool-guidance/workspace";

export const TOOL_GUIDANCE: Readonly<Record<string, string>> = {
  ...RECORDS_TOOL_GUIDANCE,
  ...RECORD_DATA_TOOL_GUIDANCE,
  ...MESSAGING_TOOL_GUIDANCE,
  ...AUTOMATION_TOOL_GUIDANCE,
  ...SOCIAL_TOOL_GUIDANCE,
  ...WORKSPACE_TOOL_GUIDANCE,
};

export const DIRECTORY_TOOL_GUIDANCE: Readonly<Record<string, string>> = {
  ...TOOL_GUIDANCE,
  ...DIRECTORY_MESSAGING_TOOL_GUIDANCE,
  ...DIRECTORY_WORKSPACE_TOOL_GUIDANCE,
};

export function buildToolGuidance(
  toolNames: Iterable<string>,
  guidance: Readonly<Record<string, string>> = TOOL_GUIDANCE,
): string {
  const lines = [...new Set(toolNames)].filter((name) => guidance[name]).map((name) => `${name}: ${guidance[name]}`);
  return lines.length ? `Tool guidance.\n${lines.join("\n")}` : "";
}
