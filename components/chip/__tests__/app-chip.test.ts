import type { ComponentType, ReactNode } from "react";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({ isTruncated: false }));

vi.mock("@/hooks/use-is-truncated", () => ({
  useIsTruncated: () => harness.isTruncated,
}));
vi.mock("@/components/ui/tooltip", () => ({
  TooltipProvider: ({ children }: { children: ReactNode }) => children,
  Tooltip: ({ children }: { children: ReactNode }) => children,
  TooltipTrigger: ({ children }: { children: ReactNode }) => children,
  TooltipContent: ({ children }: { children: ReactNode }) =>
    createElement("span", { "data-tooltip-content": true }, children),
}));

import { AppChip } from "../app-chip";

const TestAppChip = AppChip as ComponentType<{
  children?: ReactNode;
  interactive?: boolean;
  tooltip?: ReactNode;
}>;

const VariantAppChip = AppChip as ComponentType<{
  children?: ReactNode;
  variant?: "default" | "ink" | "secondary" | "warning";
}>;

beforeEach(() => {
  harness.isTruncated = false;
});

describe("AppChip overflow tooltip accessibility", () => {
  it("shows a tooltip for a truncated plain chip without adding an implicit nested tab stop", () => {
    const fullLabel = "A deliberately long single-select option";

    const complete = renderToStaticMarkup(createElement(AppChip, null, fullLabel));

    expect(complete).not.toContain('tabindex="0"');
    expect(complete).not.toContain("data-tooltip-content");

    harness.isTruncated = true;
    const truncated = renderToStaticMarkup(createElement(AppChip, null, fullLabel));

    expect(truncated).not.toContain('tabindex="0"');
    expect(truncated).toContain(`data-tooltip-content="true">${fullLabel}</span>`);
  });

  it("does not add plain-chip keyboard semantics to interactive chips", () => {
    harness.isTruncated = true;

    const markup = renderToStaticMarkup(createElement(TestAppChip, { interactive: true }, "Truncated action"));

    expect(markup).not.toContain("tabindex=");
    expect(markup).toContain("data-tooltip-content");
  });
});

describe("AppChip tooltip repeating its own label", () => {
  const name = "Implementation workshop";
  const nestedLabel = () => createElement("button", { type: "button" }, name);

  it("shows the label of a nested element only when it is truncated", () => {
    const complete = renderToStaticMarkup(createElement(TestAppChip, null, nestedLabel()));

    expect(complete).not.toContain("data-tooltip-content");

    harness.isTruncated = true;
    const truncated = renderToStaticMarkup(createElement(TestAppChip, null, nestedLabel()));

    expect(truncated).toContain(`data-tooltip-content="true">${name}</span>`);
  });

  it("treats a tooltip equal to the label as a truncation tooltip", () => {
    expect(renderToStaticMarkup(createElement(TestAppChip, { tooltip: name }, name))).not.toContain(
      "data-tooltip-content",
    );

    harness.isTruncated = true;

    expect(renderToStaticMarkup(createElement(TestAppChip, { tooltip: name }, name))).toContain(
      `data-tooltip-content="true">${name}</span>`,
    );
  });

  it("always shows a tooltip that adds information", () => {
    const markup = renderToStaticMarkup(createElement(TestAppChip, { tooltip: "Services" }, nestedLabel()));

    expect(markup).toContain('data-tooltip-content="true">Services</span>');
  });
});

describe("AppChip colours", () => {
  it("draws the stored colour named default in violet, and ink in the colour of the main action", () => {
    const stored = renderToStaticMarkup(createElement(VariantAppChip, { variant: "default" }, "Customer"));
    const ink = renderToStaticMarkup(createElement(VariantAppChip, { variant: "ink" }, "Customer"));

    expect(stored).toContain("bg-chip-blue/15 text-chip-blue-foreground");
    expect(ink).toContain("bg-primary/10 text-primary-soft-foreground");
  });
});

describe("AppChip label parts", () => {
  it("tints label and icon parts in the chip colour on coloured chips only", () => {
    const part = createElement("span", { "data-chip-part": "" }, "Lead source");
    const tinted = renderToStaticMarkup(createElement(VariantAppChip, { variant: "warning" }, part, "Trade fair"));
    const neutral = renderToStaticMarkup(createElement(VariantAppChip, { variant: "secondary" }, part, "Trade fair"));

    expect(tinted).toContain("[&amp;_[data-chip-part]]:text-current/70");
    expect(neutral).not.toContain("[&amp;_[data-chip-part]]:text-current/70");
  });
});
