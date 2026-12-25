import { describe, expect, it } from "vitest";

import { clientGraph, reachedBy, serverGraph } from "./client-graph";
import { fixtureGraph } from "./module-graph";

const PAGE = "app/page.tsx";

const graph = fixtureGraph({
  [PAGE]: 'import { Frame } from "@/components/frame";\nimport { read } from "@/core/read";\n',
  "components/frame.tsx": '"use client";\nimport "./frame.css";\nexport { Menu } from "./menu";\n',
  "components/frame.css": ".frame {}\n",
  "components/menu.tsx": [
    'import "mobx";',
    'import type { Row } from "@/core/row";',
    'import { save } from "@/app/actions";',
    'const Editor = dynamic(() => import("./editor"));',
  ].join("\n"),
  "components/editor.tsx": 'import { schema } from "zod/v4";\n',
  "app/actions.ts": '"use server";\nimport { database } from "@/prisma/db";\n',
  "core/read.ts": 'import { database } from "@/prisma/db";\n',
  "core/row.ts": "export type Row = string;\n",
  "prisma/db.ts": 'import { Pool } from "pg";\n',
});

const browser = clientGraph([PAGE], { graph });
const everything = clientGraph([PAGE], { followLazy: true, graph });
const server = serverGraph([PAGE], { graph });

describe("walk through the browser files", () => {
  it("counts from the first client file on and follows a file that only passes another one on", () => {
    expect([...browser.files]).toEqual(["components/frame.tsx", "components/frame.css", "components/menu.tsx"]);
  });

  it("leaves out a file taken only for its types and what a server action needs", () => {
    expect(everything.files).not.toContain("core/row.ts");
    expect(everything.files).not.toContain("prisma/db.ts");
  });

  it("names the files that lead to a package or a file, and only a whole name of a package", () => {
    expect(reachedBy(browser, "mobx")).toEqual([PAGE, "components/frame.tsx", "components/menu.tsx", "mobx"]);
    expect(reachedBy(browser, "components/menu.tsx")).toEqual([PAGE, "components/frame.tsx", "components/menu.tsx"]);
    expect(reachedBy(browser, "mob")).toBeNull();
  });

  it("takes in what is fetched later only when asked to", () => {
    expect(reachedBy(browser, "zod")).toBeNull();
    expect(reachedBy(everything, "zod")?.slice(-2)).toEqual(["components/editor.tsx", "zod/v4"]);
  });

  it("refuses to start from a file that does not exist", () => {
    expect(() => clientGraph(["app/gone.tsx"], { graph })).toThrow("app/gone.tsx does not exist");
  });
});

describe("walk through what the server loads", () => {
  it("counts every file, from the first one on", () => {
    expect(reachedBy(server, "pg")).toEqual([PAGE, "core/read.ts", "prisma/db.ts", "pg"]);
    expect(server.files).toContain("components/menu.tsx");
    expect(server.files).not.toContain("components/editor.tsx");
  });
});
