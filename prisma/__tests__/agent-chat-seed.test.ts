import type { SeedContext } from "../seeds/context";

import { describe, expect, it, vi } from "vitest";

import { seedAgentConversations } from "../seeds/agent-chat";
import { TEAM_SOLUTION_CONTENT } from "../seeds/solutions/team-workspace";

async function seededAnswers() {
  const upsertMessage = vi.fn().mockResolvedValue({});
  await seedAgentConversations({
    prisma: {
      agentConversation: { upsert: vi.fn().mockResolvedValue({}) },
      agentMessage: { upsert: upsertMessage },
    },
    ids: { company: "company-1", user: "user-1" },
  } as unknown as SeedContext);
  return upsertMessage.mock.calls.map(
    ([call]) => (call as { create: { parts: { text: string }[] } }).create.parts[0].text,
  );
}

const amount = (cell: string) => Number(cell.replace(/[^\d.]/g, ""));

describe("example chat of the seeded workspace", () => {
  it("ranks the deals by weighted value and calculates it from value and stage", async () => {
    const answer = (await seededAnswers()).find((text) => text.includes("ranked by weighted value"));
    const rows = (answer ?? "")
      .split("\n")
      .filter((line) => line.startsWith("|"))
      .slice(2)
      .map((line) =>
        line
          .split("|")
          .slice(1, -1)
          .map((cell) => cell.trim()),
      );
    const probability = new Map(TEAM_SOLUTION_CONTENT.stages.map((stage) => [stage.label, stage.probability ?? 0]));

    expect(rows.length).toBeGreaterThan(3);
    for (const [deal, , stage, value, weighted] of rows) {
      const share = probability.get(stage) ?? Number.NaN;
      expect([deal, amount(weighted)]).toEqual([deal, Math.round((amount(value) * share) / 100)]);
    }
    const weighted = rows.map((row) => amount(row[4]));
    expect(weighted).toEqual([...weighted].sort((left, right) => right - left));
  });
});
