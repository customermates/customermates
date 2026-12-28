import type { NavGroup } from "../nav-main";

import { LayoutGrid } from "lucide-react";
import { describe, expect, it } from "vitest";

import { resolveSidebar, sidebarDefaults } from "../sidebar-layout";
import { shortcutDestinations } from "../shortcut-destinations";

function item(key: string, href: string) {
  return { key, title: key, href, icon: LayoutGrid, visible: true };
}

const groups: NavGroup[] = [
  {
    key: "overview",
    label: "Overview",
    items: [item("dashboard", "/dashboard"), item("calendar", "/calendar"), item("inbox", "/inbox")],
  },
  {
    key: "data",
    label: "Data",
    items: [
      item("records:a", "/records/a"),
      item("records:b", "/records/b"),
      item("records:c", "/records/c"),
      item("configure-records", "/configure"),
    ],
  },
];

const defaults = sidebarDefaults(groups);

describe("shortcut destinations", () => {
  it("maps fixed pages in the sidebar, the settings entry and lists in default order", () => {
    expect(shortcutDestinations(groups, resolveSidebar(defaults, null))).toEqual({
      pages: {
        dashboard: "/dashboard",
        inbox: "/inbox",
        calendar: "/calendar",
        configure: "/configure",
        settings: "/settings/profile",
      },
      lists: ["/records/a", "/records/b", "/records/c"],
    });
  });

  it("follows the person's own sidebar order across top-level items and sections and skips hidden lists", () => {
    const resolved = resolveSidebar(defaults, {
      entries: [
        { item: "records:b" },
        { id: "custom:pinned", name: "Pinned", items: ["records:c"] },
        { id: "overview", items: ["dashboard", "calendar", "inbox"] },
        { id: "data", items: ["records:a", "configure-records"] },
      ],
      hidden: ["records:a"],
    });

    expect(shortcutDestinations(groups, resolved).lists).toEqual(["/records/b", "/records/c"]);
  });
});
