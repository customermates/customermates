import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/core/stores/use-hydrated-intl-store", () => ({ useHydratedIntlStore: () => ({}) }));

import { focusAgentComposer } from "../chat-ui";

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

function add(name: "button" | "input" | "textarea", id: string) {
  const element = document.createElement(name);
  element.id = id;
  document.body.append(element);
  return element;
}

beforeEach(() => {
  add("button", "starter").focus();
});

afterEach(() => document.body.replaceChildren());

it("moves the cursor to the message for the assistant", async () => {
  const composer = add("textarea", "agent-composer");
  focusAgentComposer();
  await nextFrame();
  expect(document.activeElement).toBe(composer);
});

it("leaves somebody alone who has gone on to another field", async () => {
  add("textarea", "agent-composer");
  const elsewhere = add("input", "elsewhere");
  focusAgentComposer();
  elsewhere.focus();
  await nextFrame();
  expect(document.activeElement).toBe(elsewhere);
});
