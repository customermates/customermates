import type { ReactNode } from "react";
import type { EmailFolder } from "@/ee/messaging/email-folders";

import { createElement, isValidElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RefreshCw } from "lucide-react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  canUpdate: true,
  mobile: false,
  provider: "mail" as string,
  moving: new Set<string>(),
  context: null as unknown,
  move: vi.fn(),
  items: [] as Array<{ children: ReactNode; onSelect: () => unknown; disabled?: boolean }>,
}));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/hooks/use-is-mobile", () => ({ useIsMobile: () => harness.mobile }));
vi.mock("@/core/stores/root-store.provider", () => ({
  useRootStore: () => ({
    userStore: { can: () => harness.canUpdate },
    messagingThreadDetailStore: {
      thread: { id: "t1", provider: harness.provider },
      folderContext: harness.context,
      movingThreadIds: harness.moving,
      moveToFolder: harness.move,
    },
  }),
}));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({
  useHydratedIntlStore: () => ({ collator: new Intl.Collator("en") }),
}));
vi.mock("@/core/errors/report-application-error", () => ({ runUserAction: (action: () => unknown) => action() }));
vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: ReactNode }) => children,
  DropdownMenuTrigger: ({ children }: { children: ReactNode }) => children,
  DropdownMenuContent: ({ children }: { children: ReactNode }) => createElement("div", {}, children),
  DropdownMenuLabel: ({ children }: { children: ReactNode }) => createElement("span", {}, children),
  DropdownMenuSeparator: () => createElement("hr"),
  DropdownMenuItem: (props: { children: ReactNode; onSelect: () => unknown; disabled?: boolean }) => {
    harness.items.push(props);
    return createElement("button", { disabled: props.disabled }, props.children);
  },
}));
vi.mock("@/components/ui/tooltip", () => ({
  Tooltip: ({ children }: { children: ReactNode }) => children,
  TooltipTrigger: ({ children }: { children: ReactNode }) => children,
  TooltipContent: () => null,
  TooltipProvider: ({ children }: { children: ReactNode }) => children,
}));

import { ThreadFolderMenu } from "../thread-folder-menu";

const RESYNC = { id: "resync", icon: RefreshCw, label: "Resync", onClick: vi.fn() };

const folder = (id: string, name: string, role: string | null = null): EmailFolder => ({
  id,
  name,
  role,
  totalCount: null,
  unreadCount: null,
});
function render(actions: (typeof RESYNC)[] = []) {
  harness.items = [];
  return renderToStaticMarkup(createElement(ThreadFolderMenu, { actions }));
}
function textOf(node: ReactNode): string {
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return typeof node === "string" ? node : "";
}
const titleOf = (item: { children: ReactNode }) => textOf(item.children);
const titles = () => harness.items.map(titleOf);

beforeEach(() => {
  vi.clearAllMocks();
  harness.canUpdate = true;
  harness.mobile = false;
  harness.provider = "mail";
  harness.moving = new Set();
  harness.context = {
    folders: [folder("inbox", "Inbox"), folder("archive", "Archive"), folder("sent", "Sent", "SENT")],
    currentFolderIds: ["archive"],
    selectedFolderIds: ["inbox", "archive", "sent"],
    canMove: true,
  };
});

describe("ThreadFolderMenu", () => {
  it("provides a named action rather than a representative folder status", () => {
    const html = render();
    const trigger = html.match(/<button[^>]*data-thread-folder-move[^>]*>[\s\S]*?<\/button>/)?.[0];

    expect(trigger).toContain('aria-label="Inbox.folders.moveConversation"');
    expect(trigger).toContain("lucide-folder-input");
    expect(trigger).not.toContain("Archive");
    expect(titles()).toEqual(["Archive", "Inbox"]);
  });

  it("can choose a folder already occupied by one email in a mixed conversation", () => {
    render();
    harness.items.find((item) => titleOf(item) === "Archive")?.onSelect();

    expect(harness.move).toHaveBeenCalledWith("archive");
  });

  it("disables the action and shows progress during a move", () => {
    harness.moving.add("t1");

    expect(render()).toContain('disabled=""');
    expect(render()).toContain("lucide-loader-circle");
  });

  it("offers no write control for read-only users, chats, or unsupported providers", () => {
    harness.canUpdate = false;
    expect(render()).toBe("");
    harness.canUpdate = true;
    harness.provider = "google";
    expect(render()).toBe("");
    harness.context = null;
    expect(render()).toBe("");
  });

  it("offers no move action to a teammate who only reads a shared conversation", () => {
    harness.context = { ...(harness.context as object), canMove: false };

    expect(render()).toBe("");
  });

  it("stands before the other actions of the thread where there is room", () => {
    const html = render([RESYNC]);

    expect(html.indexOf('aria-label="Inbox.folders.moveConversation"')).toBeLessThan(
      html.indexOf('aria-label="Resync"'),
    );
    expect(titles()).toEqual(["Archive", "Inbox"]);
  });

  it("shares one menu with the other actions on a phone, in the same order", () => {
    harness.mobile = true;
    const html = render([RESYNC]);

    expect(html.match(/aria-label="[^"]+"/g)).toEqual(['aria-label="Common.actions.moreActions"']);
    expect(titles()).toEqual(["Archive", "Inbox", "Resync"]);
    expect(html.indexOf("Inbox.folders.moveConversation")).toBeLessThan(html.indexOf("<hr"));
  });

  it("keeps the other actions within reach on a phone while the conversation moves", () => {
    harness.mobile = true;
    harness.moving.add("t1");
    const html = render([RESYNC]);

    expect(html.match(/<button[^>]*data-thread-folder-move[^>]*>/)?.[0]).not.toContain('disabled=""');
    expect(html).toContain("lucide-loader-circle");
    expect(harness.items.map((item) => [titleOf(item), item.disabled === true])).toEqual([
      ["Archive", true],
      ["Inbox", true],
      ["Resync", false],
    ]);
  });

  it("leaves the other actions as they are on a phone when there is no folder to move to", () => {
    harness.mobile = true;
    harness.context = null;

    expect(render([RESYNC])).toContain('aria-label="Resync"');
    expect(titles()).toEqual([]);
  });
});
