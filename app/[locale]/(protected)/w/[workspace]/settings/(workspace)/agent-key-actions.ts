"use server";

import type {
  DeleteAgentProviderKeyData,
  SaveAgentProviderKeyInput,
  TestAgentProviderKeyData,
} from "@/ee/agent-keys/agent-provider-key.schema";

import {
  getDeleteAgentProviderKeyInteractor,
  getGetAgentProviderKeysInteractor,
  getSaveAgentProviderKeyInteractor,
  getTestAgentProviderKeyInteractor,
} from "@/core/di";
import { serializeResult, serializeTypedResult } from "@/core/utils/action-result";

export async function saveAgentProviderKeyAction(data: SaveAgentProviderKeyInput) {
  return serializeResult(getSaveAgentProviderKeyInteractor().invoke(data));
}

export async function testAgentProviderKeyAction(data: TestAgentProviderKeyData) {
  return serializeResult(getTestAgentProviderKeyInteractor().invoke(data));
}

export async function deleteAgentProviderKeyAction(data: DeleteAgentProviderKeyData) {
  return serializeResult(getDeleteAgentProviderKeyInteractor().invoke(data));
}

export async function refreshAgentProviderKeysAction() {
  return serializeTypedResult(getGetAgentProviderKeysInteractor().invoke());
}
