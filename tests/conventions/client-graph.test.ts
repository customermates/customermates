import { describe, expect, it } from "vitest";

import { clientGraph } from "./client-graph";

const filesFrom = (file: string) => [...clientGraph([file]).files];

describe("walk through the browser files", () => {
  it("follows a file that only passes another one on", () => {
    expect(filesFrom("app/[locale]/(static)/error.tsx")).toContain("app/[locale]/error.tsx");
  });

  it("sees an import without names, also when another import follows", () => {
    expect(filesFrom("components/editor/editor.tsx")).toContain("components/editor/editor.scss");
  });

  it("leaves out a file that is imported only for its types", () => {
    expect(filesFrom("components/data-view/filter-palette/filter-palette-inline.tsx")).not.toContain(
      "components/data-view/filter-palette/filter-target.ts",
    );
  });
});
