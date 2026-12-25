import { describe, expect, it } from "vitest";

import { clientGraph, reachedBy, routeSources } from "./client-graph";
import { REPO_SCAN_TIMEOUT_MS, repoFiles } from "./walk";

// The shell and the root store come with every page of a workspace, and the store with every public form as well. What
// only one page needs is loaded by that page: one import of it here, and each of the others pays for it again.
const WORKSPACE = "app/[locale]/(protected)/w/[workspace]";
const SETTINGS = `${WORKSPACE}/settings/(workspace)/components`;
const APP_SHELL = "app/components/navigation/app-shell.tsx";
const ROOT_STORE = "app/stores/root.store.ts";

const FORBIDDEN = [
  { id: "shiki", reason: "only a page that shows code highlights it; its window belongs to that page" },
  { id: "@tiptap/starter-kit", reason: "only a page with the text editor loads all of it" },
  { id: `${WORKSPACE}/wiki/components/wiki-page.store.ts`, reason: "the layout of the Knowledge Base makes it" },
  { id: `${WORKSPACE}/dashboard/components/widget-modal.store.ts`, reason: "the dashboard makes it" },
  {
    id: `${WORKSPACE}/automations/components/automation-builder.store.ts`,
    reason: "the list of automations makes it",
  },
  { id: `${SETTINGS}/role/role-modal.store.ts`, reason: "the page with the roles makes it" },
  { id: `${SETTINGS}/webhook/webhook-delivery-modal.store.ts`, reason: "the page with the deliveries makes it" },
  { id: "components/agent-runners/agent-runner-modal.store.ts", reason: "the card with the computers makes it" },
];

describe("what every page of a workspace loads", { timeout: REPO_SCAN_TIMEOUT_MS }, () => {
  const graph = clientGraph([
    ...routeSources("app", { deep: false }),
    ...routeSources("app/[locale]/(protected)", { deep: false }),
    ...routeSources(WORKSPACE, { deep: false }),
    APP_SHELL,
  ]);

  it("holds the frame around the page and the root store", () => {
    expect([...graph.files]).toEqual(expect.arrayContaining([`${WORKSPACE}/protected-shell.tsx`, ROOT_STORE]));
  });

  it("names only stores that exist", () => {
    const stores = FORBIDDEN.map(({ id }) => id).filter((id) => id.endsWith(".ts"));
    expect(repoFiles([WORKSPACE, "components"], /\.store\.ts$/u)).toEqual(expect.arrayContaining(stores));
  });

  it.each(FORBIDDEN)("leaves $id to the page that needs it", ({ id, reason }) => {
    const chain = reachedBy(graph, id);
    expect(chain, `${id} comes with every page via:\n  ${chain?.join("\n  -> ")}\n${reason}`).toBeNull();
  });
});
