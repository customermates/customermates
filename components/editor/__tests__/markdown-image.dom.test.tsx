import type { Root } from "react-dom/client";

import { act, createElement } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: { host?: string }) => (values?.host ? `${key} ${values.host}` : key),
}));

import { forgetLoadedRemoteImages } from "@/core/rich-text/remote-image";

import { markdownImageComponents } from "../markdown-image";

const roots = new Set<Root>();

const markdown = (src: string) =>
  createElement(ReactMarkdown, { components: markdownImageComponents }, `![Logo](${src})`);

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  for (const root of roots) act(() => root.unmount());
  roots.clear();
  forgetLoadedRemoteImages();
  document.body.innerHTML = "";
});

describe("MarkdownImage", () => {
  it("requests an image from an outside host only after the viewer clicks its button", () => {
    const src = "https://tracker.example.net/pixel.png";
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.add(root);
    act(() => root.render(markdown(src)));

    expect(container.querySelector("img")).toBeNull();
    expect(container.innerHTML).not.toContain(src);
    const button = container.querySelector<HTMLButtonElement>("button[data-remote-image]");
    expect(button?.type).toBe("button");
    expect(button?.textContent).toBe("Editor.loadRemoteImage tracker.example.net");

    act(() => button?.click());

    expect(container.querySelector("img")?.getAttribute("src")).toBe(src);
    expect(container.querySelector("img")?.getAttribute("alt")).toBe("Logo");
    expect(container.querySelector("button[data-remote-image]")).toBeNull();
  });

  it("hydrates a server-rendered image on the app's own address into the image without a mismatch", () => {
    const src = `${window.location.origin}/api/v1/files/file-1/content`;
    const container = document.createElement("div");
    container.innerHTML = renderToString(markdown(src));
    document.body.append(container);
    expect(container.querySelector("img")).toBeNull();

    const recoverable = vi.fn();
    act(() => {
      roots.add(hydrateRoot(container, markdown(src), { onRecoverableError: recoverable }));
    });

    expect(recoverable).not.toHaveBeenCalled();
    expect(container.querySelector("img")?.getAttribute("src")).toBe(src);
  });

  it("shows a relative upload address right away", () => {
    const src = "/api/v1/files/file-1/content";
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.add(root);
    act(() => root.render(markdown(src)));

    expect(container.querySelector("img")?.getAttribute("src")).toBe(src);
  });
});
