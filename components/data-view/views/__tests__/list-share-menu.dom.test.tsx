import type { Root } from "react-dom/client";
import type { DataViewChipDto } from "@/core/data-view/data-view-state.schema";
import type { ListShareTarget } from "../list-share-menu";

import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { Share2 } from "lucide-react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => {
  const loadEditor = vi.fn();
  return { loadEditor, publicFormActions: { loadEditor }, copy: vi.fn(), refresh: vi.fn() };
});

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/records/leads" }));
vi.mock("@/i18n/navigation", () => ({ IntlLink: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));
vi.mock("@/core/utils/clipboard", () => ({ copyToClipboard: harness.copy }));
vi.mock("@/core/errors/report-application-error", () => ({
  reportApplicationError: vi.fn(),
  runUserAction: (action: () => unknown) => action(),
}));
vi.mock("@/core/stores/root-store.provider", () => ({
  useRootStore: () => ({ publicFormActions: harness.publicFormActions }),
}));
vi.mock("@/components/public-form/public-form-dialog", () => ({
  PublicFormDialog: ({ typeId, listLabel, onClose }: { typeId: string; listLabel: string; onClose: () => void }) =>
    createElement(
      "button",
      { id: "public-form-dialog", "data-type": typeId, "data-opener": document.activeElement?.id, onClick: onClose },
      listLabel,
    ),
}));
vi.mock("../share-view-dialog", () => ({
  ShareViewDialog: ({
    view,
    link,
    onOpenChange,
    onShared,
  }: {
    view: DataViewChipDto | null;
    link: string;
    onOpenChange: (open: boolean) => void;
    onShared: () => Promise<void>;
  }) =>
    createElement(
      "button",
      {
        id: "share-view-dialog",
        "data-link": link,
        "data-opener": document.activeElement?.id,
        onClick: () => {
          void onShared();
          onOpenChange(false);
        },
      },
      view?.name,
    ),
}));

import { TopBarPrimaryButton } from "@/components/shared/top-bar-action-buttons";
import { TYPE_ID, editor, savedForm } from "@/components/public-form/__tests__/public-form-fixtures";
import { ListShareDialogs, ListShareRows, shareableView } from "../list-share-menu";

const OWN = { id: "11000000-0000-4000-8000-000000000001", name: "Hot leads" } as DataViewChipDto;
const SHARED = {
  id: "11000000-0000-4000-8000-000000000002",
  name: "Team view",
  sharedBy: { name: "Ana" },
} as unknown as DataViewChipDto;

let container: HTMLDivElement;
let root: Root;

function ListShare({ activeViewKey }: { activeViewKey: string }) {
  const [target, setTarget] = useState<ListShareTarget | null>(null);
  const store = {
    views: [OWN, SHARED],
    activeViewKey,
    viewPathname: undefined,
    refresh: harness.refresh,
  } as never;

  return (
    <>
      <TopBarPrimaryButton
        anchorId="records-share"
        icon={Share2}
        label="Share"
        menu={<ListShareRows store={store} typeId={TYPE_ID} onShare={setTarget} />}
      />

      <ListShareDialogs
        listLabel="Leads"
        store={store}
        target={target}
        typeId={TYPE_ID}
        onClose={() => setTarget(null)}
      />
    </>
  );
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function openMenu(activeViewKey = OWN.id) {
  act(() => root.render(<ListShare key={activeViewKey} activeViewKey={activeViewKey} />));
  act(() => {
    document
      .getElementById("records-share")
      ?.dispatchEvent(new MouseEvent("pointerdown", { button: 0, bubbles: true, cancelable: true }));
  });
  await settle();
}

const item = (attribute: string) => document.querySelector<HTMLElement>(`[role="menuitem"][${attribute}]`);
const dialog = (id: string) => container.querySelector<HTMLElement>(`#${id}`);

async function choose(attribute: string) {
  act(() => item(attribute)?.click());
  await settle();
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  harness.copy.mockResolvedValue(true);
  harness.loadEditor.mockResolvedValue({ ok: true, data: editor({ form: null }) });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("shareableView", () => {
  it("offers only a saved view of the person's own", () => {
    expect(shareableView([OWN, SHARED], OWN.id)).toBe(OWN);
    expect(shareableView([OWN, SHARED], SHARED.id)).toBeNull();
    expect(shareableView([OWN, SHARED], "all")).toBeNull();
  });
});

describe("sharing a list as a public form", () => {
  it("invites to set up a form while the list has none", async () => {
    await openMenu();

    expect(harness.loadEditor).toHaveBeenCalledWith(TYPE_ID);
    expect(item("data-share-public-form")?.textContent).toContain("PublicForm.dialog.none");
    expect(item("data-share-public-form-link")).toBeNull();
  });

  it("shows whether the form is on, how many submissions it has and its link", async () => {
    const form = savedForm({ enabled: false, submissionCount: 12 });
    harness.loadEditor.mockResolvedValue({ ok: true, data: editor({ form }) });
    await openMenu();

    expect(item("data-share-public-form")?.textContent).toContain(
      'PublicForm.dialog.status:{"state":"off","count":12}',
    );
    expect(item("data-share-public-form-link")?.textContent).toContain(form.url);
    const link = item("data-share-public-form-link")?.querySelector<HTMLElement>("[data-share-menu-description]");
    expect(link?.className).toContain("truncate");
    expect(link?.textContent).toBe(form.url);

    await choose("data-share-public-form-link");
    expect(harness.copy).toHaveBeenCalledWith(form.url);
  });

  it("opens the form editor in its own dialog once the menu has closed", async () => {
    await openMenu();

    act(() => item("data-share-public-form")?.click());
    expect(dialog("public-form-dialog")).toBeNull();

    await settle();
    expect(dialog("public-form-dialog")?.dataset.type).toBe(TYPE_ID);
    expect(dialog("public-form-dialog")?.dataset.opener).toBe("records-share");
    expect(dialog("public-form-dialog")?.textContent).toBe("Leads");
    expect(document.querySelector('[role="menu"]')).toBeNull();

    act(() => dialog("public-form-dialog")?.click());
    expect(dialog("public-form-dialog")).toBeNull();
  });

  it("offers the public form even while no saved view is open, as in the demo", async () => {
    const form = savedForm({ enabled: true, submissionCount: 3 });
    harness.loadEditor.mockResolvedValue({ ok: true, data: editor({ form }) });
    await openMenu("all");

    expect(harness.loadEditor).toHaveBeenCalledWith(TYPE_ID);
    expect(item("data-share-public-form")?.textContent).toContain('PublicForm.dialog.status:{"state":"on","count":3}');
    expect(item("data-share-public-form-link")).not.toBeNull();

    await choose("data-share-public-form");
    expect(dialog("public-form-dialog")).not.toBeNull();
  });
});

describe("sharing the open view of a list", () => {
  it("shares the active saved view with its link", async () => {
    await openMenu(OWN.id);

    expect(item("data-share-view")?.getAttribute("aria-disabled")).toBeNull();
    await choose("data-share-view");

    expect(dialog("share-view-dialog")?.textContent).toBe("Hot leads");
    expect(dialog("share-view-dialog")?.dataset.link).toContain(`/records/leads?view=${OWN.id}`);
    expect(dialog("share-view-dialog")?.dataset.opener).toBe("records-share");

    act(() => dialog("share-view-dialog")?.click());
    expect(harness.refresh).toHaveBeenCalledOnce();
    expect(dialog("share-view-dialog")).toBeNull();
  });

  it("asks to save a view first while the unsaved list or someone else's view is open", async () => {
    await openMenu("all");
    expect(item("data-share-view")?.getAttribute("aria-disabled")).toBe("true");
    expect(item("data-share-view")?.textContent).toContain("DataView.share.saveViewFirst");

    await openMenu(SHARED.id);
    expect(item("data-share-view")?.getAttribute("aria-disabled")).toBe("true");
  });
});
