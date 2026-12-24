import { describe, expect, it } from "vitest";

import { clientGraph } from "./client-graph";

// The shell of the signed-in app loads some parts after the page. A style sheet that only such a part imports is
// still loading when somebody leaves the page at once, and WebKit reports that as an unhandled rejection.
const SHELL = "app/[locale]/(protected)/w/[workspace]/protected-shell.tsx";

function styleSheets(options: { followLazy: boolean }): string[] {
  const graph = clientGraph([SHELL], options);
  return [...graph.files, ...graph.packages.keys()].filter((id) => /\.s?css$/u.test(id));
}

describe("style sheets of the signed-in shell", () => {
  it("come with the page, also those of the parts loaded after it", () => {
    const withThePage = styleSheets({ followLazy: false });
    const late = styleSheets({ followLazy: true }).filter((sheet) => !withThePage.includes(sheet));

    expect(withThePage).not.toEqual([]);
    expect(late, `import the sheet in ${SHELL}`).toEqual([]);
  });
});
