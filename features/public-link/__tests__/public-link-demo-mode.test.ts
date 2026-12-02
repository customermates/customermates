import { describe, expect, it } from "vitest";

import { isAllowedInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";

import { GetPublicLinkSettingsInteractor } from "../get-public-link-settings.interactor";
import { SetPublicLinksAllowedInteractor } from "../set-public-links-allowed.interactor";

describe("Public link settings demo-mode policy", () => {
  it("lets the demo open Settings, General while switching public links stays blocked", () => {
    expect(isAllowedInDemoMode(GetPublicLinkSettingsInteractor)).toBe(true);
    expect(isAllowedInDemoMode(SetPublicLinksAllowedInteractor)).toBe(false);
  });
});
