import { describe, expect, it } from "vitest";

import { workspaceDisplayName } from "../workspace-display-name";

describe("workspaceDisplayName", () => {
  it("falls back to the localized name for an unnamed workspace", () => {
    expect(workspaceDisplayName("  Taxes  ", "Workspace")).toBe("Taxes");
    expect(workspaceDisplayName(null, "Workspace")).toBe("Workspace");
    expect(workspaceDisplayName("   ", "Workspace")).toBe("Workspace");
  });
});
