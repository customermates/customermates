import { describe, expect, it } from "vitest";

import {
  AGENT_MODELS,
  SHIPPED_AGENT_MODEL_KEY,
  agentModelWorstCasePromptTokens,
  isAgentModelKey,
  isAgentModelWithinBudgetEnvelope,
  resolveAdvancedAgentModel,
  resolveAgentModel,
} from "../model-catalog";
import {
  agentModelConfirmsOutboundMessages,
  agentModelRejectsEditedThinkingHistory,
  assertSameAdmissionEnvelope,
  assertServableEntry,
} from "../agent-model";
import { lowestModelPromptTierBoundary } from "../model-pricing";

describe("shipped agent models", () => {
  it("keeps every purpose entry servable inside its pricing envelope", () => {
    for (const [purpose, model] of Object.entries(AGENT_MODELS)) {
      expect(() => assertServableEntry(purpose, model)).not.toThrow();
      expect(isAgentModelWithinBudgetEnvelope(model), purpose).toBe(true);
    }
  });

  it("resolves the persisted shipped key to the entry for the turn purpose", () => {
    expect(SHIPPED_AGENT_MODEL_KEY).toBe("balanced");
    expect(resolveAgentModel()).toBe(AGENT_MODELS.chat);
    expect(resolveAgentModel(null)).toBe(AGENT_MODELS.chat);
    expect(resolveAgentModel("balanced", "chat")).toBe(AGENT_MODELS.chat);
    expect(resolveAgentModel(null, "routine")).toBe(AGENT_MODELS.routine);
    expect(resolveAgentModel("balanced", "routine")).toBe(AGENT_MODELS.routine);
  });

  it("uses medium effort for standard chat and routines, low for advanced chat and setup planning and no thinking for every Haiku structured purpose", () => {
    expect(AGENT_MODELS.chat.reasoningEffort).toBe("medium");
    expect(AGENT_MODELS.chatAdvanced.reasoningEffort).toBe("low");
    expect(AGENT_MODELS.routine.reasoningEffort).toBe("medium");
    expect(AGENT_MODELS.setupPlanning.reasoningEffort).toBe("low");
    for (const purpose of ["wikiSynthesis", "wikiSummary", "setupDrafting"] as const)
      expect(AGENT_MODELS[purpose].reasoningEffort, purpose).toBe("none");
    expect(AGENT_MODELS.wikiSummary).toMatchObject({ maxOutputTokens: 512 });
  });

  it("pins every entry to Claude on Vertex Anthropic in the EU, Sonnet only for advanced chat and workspace-setup planning", () => {
    for (const [purpose, model] of Object.entries(AGENT_MODELS)) {
      expect(model).toMatchObject({
        modelId: ["chatAdvanced", "setupPlanning"].includes(purpose)
          ? "anthropic/claude-sonnet-5.6"
          : "anthropic/claude-haiku-5.5",
        servingProvider: "vertexAnthropic",
        inferenceRegion: "eu",
      });
    }
  });

  it("offers the advanced model for chat only, and never changes what the shipped key resolves to", () => {
    expect(resolveAdvancedAgentModel()).toBe(AGENT_MODELS.chatAdvanced);
    expect(resolveAdvancedAgentModel("balanced", "chat")).toBe(AGENT_MODELS.chatAdvanced);
    expect(resolveAdvancedAgentModel(null, "routine")).toBeNull();
    expect(() => resolveAdvancedAgentModel("fast")).toThrow(/Unknown agent model/);
    expect(resolveAgentModel()).toBe(AGENT_MODELS.chat);
    expect(resolveAgentModel().modelId).toBe("anthropic/claude-haiku-5.5");
  });

  it("measures a request once for both chat models, so they must share one admission envelope", () => {
    for (const key of ["servingProvider", "inferenceRegion", "maxContextTokens", "maxToolResultChars"] as const)
      expect(AGENT_MODELS.chatAdvanced[key]).toBe(AGENT_MODELS.chat[key]);
    expect(() =>
      assertSameAdmissionEnvelope("chatAdvanced", AGENT_MODELS.chatAdvanced, AGENT_MODELS.chat),
    ).not.toThrow();
    for (const change of [
      { maxContextTokens: 64_000 },
      { maxToolResultChars: 5000 },
      { inferenceRegion: "us" as const },
      { servingProvider: "anthropic" },
      { modelId: "openai/gpt-5" },
    ]) {
      expect(() =>
        assertSameAdmissionEnvelope("chatAdvanced", { ...AGENT_MODELS.chatAdvanced, ...change }, AGENT_MODELS.chat),
      ).toThrow(/measured once and may run on either/);
    }
  });

  it("marks only the advanced model as one that rejects edited thinking history and confirms outbound messages", () => {
    expect(agentModelRejectsEditedThinkingHistory(AGENT_MODELS.chatAdvanced.modelId)).toBe(true);
    expect(agentModelConfirmsOutboundMessages(AGENT_MODELS.chatAdvanced.modelId)).toBe(true);
    for (const purpose of ["chat", "routine"] as const) {
      expect(agentModelRejectsEditedThinkingHistory(AGENT_MODELS[purpose].modelId), purpose).toBe(false);
      expect(agentModelConfirmsOutboundMessages(AGENT_MODELS[purpose].modelId), purpose).toBe(false);
    }
  });

  it("drafts workspace setup with Haiku without thinking and plans it with Sonnet at low effort, since Sonnet 5.6 cannot turn thinking off", () => {
    expect(AGENT_MODELS.setupDrafting).toMatchObject({
      modelId: "anthropic/claude-haiku-5.5",
      reasoningEffort: "none",
    });
    expect(AGENT_MODELS.setupPlanning).toMatchObject({
      modelId: "anthropic/claude-sonnet-5.6",
      reasoningEffort: "low",
      maxOutputTokens: 16_384,
    });
  });

  it.each([undefined, "none", "minimal"] as const)(
    "refuses a model that always thinks when its entry asks for effort %s",
    (reasoningEffort) => {
      expect(() => assertServableEntry("setupPlanning", { ...AGENT_MODELS.setupPlanning, reasoningEffort })).toThrow(
        /rejects a request that turns thinking off/,
      );
    },
  );

  it("gives only setup planning a longer timeout, for a plan part with up to 16K output tokens", () => {
    expect(AGENT_MODELS.setupPlanning.timeoutMs).toBe(180_000);
    for (const [purpose, model] of Object.entries(AGENT_MODELS))
      if (purpose !== "setupPlanning") expect(model, purpose).not.toHaveProperty("timeoutMs");
  });

  it("keeps the Haiku worst-case prompt below its first pricing tier boundary", () => {
    const boundary = lowestModelPromptTierBoundary(
      AGENT_MODELS.chat.modelId,
      AGENT_MODELS.chat.servingProvider,
      AGENT_MODELS.chat.inferenceRegion,
    );
    expect(boundary).toBe(100_001);
    for (const model of Object.values(AGENT_MODELS)) {
      expect(model.maxContextTokens).toBe(65_000);
      expect(agentModelWorstCasePromptTokens(model)).toBe(100_000);
      expect(agentModelWorstCasePromptTokens(model)).toBeLessThan(boundary ?? 0);
    }
    expect(isAgentModelWithinBudgetEnvelope({ ...AGENT_MODELS.chat, maxContextTokens: 65_001 })).toBe(false);
  });
});

describe("agent model keys", () => {
  it("accepts only the shipped key and refuses to resolve any other", () => {
    expect(isAgentModelKey("balanced")).toBe(true);
    expect(isAgentModelKey("fast")).toBe(false);
    expect(isAgentModelKey("bench:retired-arm")).toBe(false);
    expect(() => resolveAgentModel("fast")).toThrow(/Unknown agent model/);
    expect(() => resolveAgentModel("bench:retired-arm")).toThrow(/Unknown agent model/);
  });

  it("refuses an entry whose model has no pinned price in its region", () => {
    expect(() => assertServableEntry("unpinned", { ...AGENT_MODELS.chat, inferenceRegion: "us" })).toThrow(
      /No pinned pricing/,
    );
  });
});
