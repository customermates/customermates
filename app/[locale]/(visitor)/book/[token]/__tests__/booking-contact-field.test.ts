import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { BookingContactField } from "../booking-contact-field";

const shown = (error?: string) =>
  renderToStaticMarkup(
    createElement(BookingContactField, {
      id: "booking-email",
      label: "Email",
      error,
      type: "email",
      value: "",
      onChange: vi.fn(),
    }),
  );

describe("a visitor's own details on the booking page", () => {
  it("says below the field what is wrong with it", () => {
    const html = shown("Enter a valid email address.");

    expect(html).toContain('for="booking-email"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="booking-email-error"');
    expect(html).toMatch(/id="booking-email-error"[^>]*>Enter a valid email address\.</u);
  });

  it("says nothing as long as nothing is wrong", () => {
    expect(shown()).toContain('aria-invalid="false"');
    expect(shown()).not.toContain("booking-email-error");
  });
});
