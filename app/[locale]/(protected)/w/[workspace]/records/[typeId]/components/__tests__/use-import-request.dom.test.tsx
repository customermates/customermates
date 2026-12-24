import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const address = vi.hoisted(() => ({ search: "" }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(address.search) }));

import { useImportRequest } from "../use-import-request";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const openImport = vi.fn();
let root: Root;

function Page({ canImport }: { canImport: boolean }) {
  useImportRequest(canImport, openImport);
  return null;
}

async function open(search: string, canImport = true) {
  address.search = search;
  window.history.replaceState(null, "", `/records/contacts${search}`);
  act(() => root.render(<Page canImport={canImport} />));
  await new Promise((resolve) => window.requestAnimationFrame(resolve));
}

beforeEach(() => {
  openImport.mockReset();
  root = createRoot(document.createElement("div"));
});

afterEach(() => act(() => root.unmount()));

describe("import request", () => {
  it("opens the import once and leaves the rest of the address", async () => {
    await open("?import=true&view=all");
    expect(openImport).toHaveBeenCalledOnce();
    expect(window.location.search).toBe("?view=all");

    await open("?view=all");
    expect(openImport).toHaveBeenCalledOnce();

    await open("?import=true");
    expect(openImport).toHaveBeenCalledTimes(2);
  });

  it("stays quiet without the request", async () => {
    await open("");
    expect(openImport).not.toHaveBeenCalled();
  });

  it("opens nothing for a member who may not add records", async () => {
    await open("?import=true", false);
    expect(openImport).not.toHaveBeenCalled();
    expect(window.location.search).toBe("");
  });
});
