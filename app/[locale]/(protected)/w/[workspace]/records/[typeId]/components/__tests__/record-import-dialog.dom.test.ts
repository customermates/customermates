import { act, createElement, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IntlStore } from "@/core/stores/intl.store";
import { NavigationGuardController } from "@/core/stores/navigation-guard.controller";
import { model } from "@/features/data-transfer/import/xlsx/__tests__/xlsx-fixture";
import { RecordExportSchema } from "@/features/data-transfer/record-transfer.schema";

const harness = vi.hoisted(() => ({
  intlStore: {} as unknown,
  navigationGuard: null as unknown,
  user: null as unknown,
}));

vi.mock("next-intl", () => ({ useLocale: () => "en", useTranslations: () => (key: string) => key }));
vi.mock("@/components/shared/use-navigate-to-href", () => ({ useNavigateToHref: () => vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));
vi.mock("@/core/errors/report-application-error", () => ({
  runUserAction: (run: () => Promise<void>) => void run(),
  reportApplicationError: vi.fn(),
}));
vi.mock("@/core/stores/root-store.provider", () => ({
  useRootStore: () => ({
    intlStore: harness.intlStore,
    navigationGuard: harness.navigationGuard,
    userStore: { user: harness.user },
  }),
}));
vi.mock("../../../actions", () => ({ importRecordsAction: (...args: unknown[]) => importMock(...args) }));
vi.mock("../xlsx-import-ports", () => ({ xlsxImportPorts: () => ({}) }));
vi.mock("@/components/modal/app-modal", async () => {
  const React = await import("react");
  return {
    AppModal: ({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) =>
      open
        ? React.createElement(
            "div",
            { role: "dialog" },
            React.createElement("button", { onClick: onClose }, "Close"),
            children,
          )
        : null,
    AppModalTitle: ({ children, className }: { children: ReactNode; className?: string }) =>
      React.createElement("h2", { className }, children),
  };
});
import { RecordImportDialog } from "../record-import-dialog";

const typeId = "10000000-0000-4000-8000-000000000001";
let root: Root;
let container: HTMLElement;
let navigationGuard: NavigationGuardController;
const importMock = vi.hoisted(() => vi.fn());
const onImported = vi.fn();
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function document(recordId: string) {
  const time = "2026-10-02T12:00:00.000Z";
  return RecordExportSchema.parse({
    format: "customermates-records",
    version: 1,
    typeId,
    schemaRevision: 1,
    exportedAt: time,
    records: [
      {
        ref: { typeId, recordId },
        version: 1,
        schemaRevision: 1,
        createdAt: time,
        updatedAt: time,
        fields: [],
        assignedUserIds: [],
        assignedUsers: [],
        relationships: [],
      },
    ],
    links: [],
  });
}
function Harness() {
  const [open, setOpen] = useState(true);
  return createElement(
    "div",
    null,
    createElement("button", { onClick: () => setOpen(true) }, "Reopen"),
    createElement(RecordImportDialog, { open, onOpenChange: setOpen, typeId, schemaRevision: 1, onImported }),
  );
}
function button(label: string) {
  const element = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === label);
  if (!element) throw new Error(`Missing button ${label}`);
  return element;
}
async function select(name: string, contents: Promise<string>) {
  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  const file = new File(["fixture"], name, { type: "application/json" });
  Object.defineProperty(file, "text", { value: () => contents });
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await Promise.resolve();
  });
}
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
async function selectTable(name: string, contents: string) {
  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  const file = new File(["fixture"], name, { type: "text/csv" });
  Object.defineProperty(file, "arrayBuffer", {
    value: () => Promise.resolve(new TextEncoder().encode(contents).buffer),
  });
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  act(() => void input.dispatchEvent(new Event("change", { bubbles: true })));
  await vi.waitFor(async () => {
    await settle();
    expect(button("DataTransfer.xlsxImport.next").disabled).toBe(false);
  });
}
async function advance() {
  act(() => button("DataTransfer.xlsxImport.next").click());
  await settle();
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  importMock.mockReset();
  importMock.mockResolvedValue({ ok: true, data: { created: 1, updated: 0 } });
  onImported.mockReset();
  onImported.mockResolvedValue(undefined);
  navigationGuard = new NavigationGuardController();
  harness.navigationGuard = navigationGuard;
  container = window.document.createElement("div");
  window.document.body.append(container);
  root = createRoot(container);
  act(() => root.render(createElement(Harness)));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("record import selection ownership", () => {
  it("imports the latest selected file when an earlier file finishes parsing later", async () => {
    const earlier = deferred<string>();
    const a = document("10000000-0000-4000-8000-000000000002");
    const b = document("10000000-0000-4000-8000-000000000003");
    await select("Earlier.json", earlier.promise);
    await select("Latest.json", Promise.resolve(JSON.stringify(b)));
    await act(async () => {
      earlier.resolve(JSON.stringify(a));
      await earlier.promise;
    });
    expect(container.textContent).toContain("Latest.json");
    expect(container.textContent).not.toContain("Earlier.json");
    await act(async () => {
      button("DataTransfer.recordImport.submit").click();
      await Promise.resolve();
    });
    expect(importMock.mock.calls[0][0].document).toEqual(b);
  });

  it("does not restore a file or enable import after its modal closes and reopens", async () => {
    const earlier = deferred<string>();
    await select("Earlier.json", earlier.promise);
    act(() => button("Close").click());
    act(() => button("Reopen").click());
    await act(async () => {
      earlier.resolve(JSON.stringify(document("10000000-0000-4000-8000-000000000002")));
      await earlier.promise;
    });
    expect(container.textContent).not.toContain("Earlier.json");
    expect(button("DataTransfer.recordImport.submit").disabled).toBe(true);
    expect(importMock).not.toHaveBeenCalled();
  });
});

describe("a refresh of the page during an import", () => {
  it("waits until a running import is finished", async () => {
    const refresh = vi.fn();
    const running = deferred<{ ok: true; data: { created: number; updated: number } }>();
    importMock.mockReturnValue(running.promise);
    await select("Contacts.json", Promise.resolve(JSON.stringify(document("10000000-0000-4000-8000-000000000002"))));
    act(() => button("DataTransfer.recordImport.submit").click());
    act(() => navigationGuard.requestRouteRefreshWhenSafe(refresh));
    expect(importMock).toHaveBeenCalledOnce();
    expect(refresh).not.toHaveBeenCalled();

    await act(async () => {
      running.resolve({ ok: true, data: { created: 1, updated: 0 } });
      await running.promise;
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("waits until the window with the columns of a table is closed", async () => {
    const refresh = vi.fn();
    act(() => root.unmount());
    root = createRoot(container);
    act(() =>
      root.render(
        createElement(RecordImportDialog, {
          open: true,
          onOpenChange: vi.fn(),
          typeId,
          schemaRevision: model.revision,
          model,
          onImported,
        }),
      ),
    );
    await selectTable("projects.csv", "Name\nAtlas");
    await advance();
    act(() => navigationGuard.requestRouteRefreshWhenSafe(refresh));
    expect(refresh).not.toHaveBeenCalled();

    act(() => button("Close").click());
    expect(refresh).toHaveBeenCalledOnce();
  });
});

describe("numbers and dates of an imported table", () => {
  afterEach(() => {
    harness.intlStore = {};
    harness.user = null;
  });

  function openFor(notation: string) {
    harness.user = { formattingLocale: notation };
    const intlStore = new IntlStore({ userStore: { user: harness.user }, localeStore: { locale: "en" } } as never);
    intlStore.markClientHydrated();
    harness.intlStore = intlStore;
    act(() => root.unmount());
    root = createRoot(container);
    act(() =>
      root.render(
        createElement(RecordImportDialog, {
          open: true,
          onOpenChange: vi.fn(),
          typeId,
          schemaRevision: model.revision,
          model,
          onImported,
        }),
      ),
    );
  }

  async function previewCells(table: string) {
    await selectTable("projects.csv", table);
    await advance();
    await advance();
    return [...container.querySelectorAll("tbody td")].slice(1).map((cell) => cell.textContent);
  }

  it.each([
    { notation: "de", hours: "1.500", start: "3. Apr. 2026" },
    { notation: "en", hours: "1.5", start: "Mar 4, 2026" },
  ])("reads them in the $notation notation of the person, not in the language of the app", async (person) => {
    openFor(person.notation);
    const cells = await previewCells("Name;Hours;Start date\nAtlas;1.500;03/04/2026");
    expect(cells).toEqual(["Atlas", person.hours, person.start]);
  });

  it.each([
    { languages: ["de-DE", "de"], notation: "en", phone: "+493023125000" },
    { languages: ["de", "en-US", "en"], notation: "de", phone: "+493023125000" },
    { languages: ["de", "en-US", "en"], notation: "system", phone: "030 23125000" },
  ])(
    "reads phone numbers for the country of the browser $languages, then of the number format $notation",
    async ({ languages, notation, phone }) => {
      const browser = vi.spyOn(window.navigator, "languages", "get").mockReturnValue(languages);
      openFor(notation);
      expect(await previewCells("Name;Phone\nAtlas;030 23125000")).toEqual(["Atlas", phone]);
      expect(button("DataTransfer.xlsxImport.next").disabled).toBe(!phone.startsWith("+"));
      browser.mockRestore();
    },
  );
});
