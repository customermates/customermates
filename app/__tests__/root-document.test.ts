import { expect, it, vi } from "vitest";

vi.mock("@/env", () => ({ env: { APP_MODE: "demo" } }));
vi.mock("../fonts", () => ({ latin: { className: "", variable: "" }, mono: { variable: "" } }));
vi.mock("../providers", () => ({ Providers: () => null }));

import { RootDocument } from "../root-document";

it("tells the browser which edition this server runs", () => {
  const page = RootDocument({ children: null, displayLanguage: "en", messages: {} });

  expect(page.props).toMatchObject({ "data-app-mode": "demo" });
});
