import { describe, expect, it } from "vitest";

import { readSourceText } from "./walk";

describe("Node version", () => {
  it("is fixed in every file that chooses it, and the tests run on that line", () => {
    const { engines } = JSON.parse(readSourceText("package.json"));

    expect(engines?.node).toBe("^24.15.0");
    expect(readSourceText(".nvmrc").trim()).toBe("24.18.0");
    expect(readSourceText(".node-version").trim()).toBe("24.18.0");
    expect(process.versions.node.split(".")[0]).toBe("24");
  });
});
