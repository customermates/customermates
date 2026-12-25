import type { AppMode } from "@/core/config/environment";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const rootStore = vi.hoisted(() => ({ appMode: "cloud" as AppMode }));

vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => rootStore }));

import { UnavailableCard } from "../unavailable-card";

const TEXTS = {
  title: "Form not available",
  subtitle: "This page cannot be opened",
  body: "Ask the person who shared it for a new one.",
  homeLabel: "Go to customermates.com",
};

function cardOn(appMode: AppMode) {
  rootStore.appMode = appMode;
  return renderToStaticMarkup(createElement(UnavailableCard, TEXTS));
}

describe("UnavailableCard", () => {
  it("says what is not available and leads to the Customermates site on the hosted product", () => {
    const card = cardOn("cloud");

    expect(card).toMatch(/<h1[^>]*>Form not available<\/h1>/);
    expect(card).toContain(TEXTS.subtitle);
    expect(card).toContain(TEXTS.body);
    expect(card).toMatch(/<a href="https:\/\/customermates\.com"[^>]*>Go to customermates\.com<\/a>/);
  });

  it("offers no way to the vendor on a self-hosted instance", () => {
    const card = cardOn("self-hosted");

    expect(card).toContain(TEXTS.body);
    expect(card).not.toContain("<a ");
  });
});
