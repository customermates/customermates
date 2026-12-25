import type { SolutionStageTab } from "../solution-stage-tab";

import { describe, expect, it, vi } from "vitest";

vi.mock("@/env", () => ({ env: { APP_MODE: "cloud" } }));
vi.mock("next-intl/server", () => ({
  getTranslations: () =>
    Promise.resolve((key: string, values?: Record<string, string>) => (values ? `${key}: ${values.area}` : key)),
}));
vi.mock("../homepage-product-stage", () => ({ HomepageProductStage: () => null }));

import { SolutionProductStage } from "../solution-product-stage";

async function stageTabs(): Promise<SolutionStageTab[]> {
  const stage = await SolutionProductStage({ extraTabs: ["agents"], locale: "en", solutionId: "consultants" });
  return stage.props.tabs;
}

describe("the product stage of a kind of business", () => {
  it("describes the picture that is shown, also in an area without one of its own", async () => {
    const tabs = await stageTabs();
    const dashboard = tabs.find(({ id }) => id === "dashboard");
    const agents = tabs.find(({ id }) => id === "agents");

    expect(dashboard?.alt).toBe("alt: tabs.dashboard");
    expect(agents).toMatchObject({ alt: dashboard?.alt, hasOwnPoster: false, poster: dashboard?.poster });
    for (const { alt, hasOwnPoster, label } of tabs) if (hasOwnPoster) expect(alt).toBe(`alt: ${label}`);
  });
});
