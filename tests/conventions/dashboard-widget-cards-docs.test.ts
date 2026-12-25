import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { CONTENT_LOCALES } from "@/i18n/locale-registry";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

type Titles = { [key: string]: string | Titles };

type Messages = {
  Dashboard: {
    widgetKinds: { activityTimeline: string };
    widgetEditor: { kind: { scratchTitle: string }; starters: Titles };
  };
};

const cardTitles = (cards: Titles): string[] =>
  Object.entries(cards).flatMap(([key, value]) => {
    if (typeof value !== "string") return cardTitles(value);
    return key === "title" ? [value] : [];
  });

describe("widget cards in the dashboard documentation", () => {
  it.each(CONTENT_LOCALES)("names every card of the widget picker as the app does in %s", (locale) => {
    const { Dashboard: messages } = JSON.parse(read(`i18n/locales/${locale}.json`)) as Messages;
    const titles = [...cardTitles(messages.widgetEditor.starters), messages.widgetKinds.activityTimeline];
    const paragraph = read(`content/docs/${locale}/app-dashboard.mdx`)
      .split("\n\n")
      .find((block) => block.includes(`**${messages.widgetEditor.kind.scratchTitle}**`));

    expect(titles.length).toBeGreaterThan(1);
    expect(paragraph).toBeDefined();
    expect(titles.filter((title) => !paragraph!.includes(`**${title}**`))).toEqual([]);
  });
});
