import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { APP_LOCALES } from "@/i18n/locale-registry";
import { serializeInteractorFailure } from "@/core/validation/validation.utils";
import { createErrorHandler } from "@/core/validation/zod-parse-context";
import { UpdateWikiPageSchema } from "../update-wiki-page.interactor";

import { MAX_RICH_TEXT_MARKDOWN_LENGTH } from "@/core/validation/rich-text-document";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { UNTRUSTED_RECORD_TEXT_CLOSE, UNTRUSTED_RECORD_TEXT_OPEN } from "@/core/validation/untrusted-markers";

import { WIKI_TITLE_MAX_LENGTH, WikiPageInputSchema, canonicalWikiMarkdown } from "../wiki.schema";

describe("WikiPageInputSchema", () => {
  it.each(APP_LOCALES)("localizes an empty page update with the real error map in %s", (locale) => {
    const errors = JSON.parse(readFileSync(join(process.cwd(), "i18n/locales", `${locale}.json`), "utf8")).Common
      .errors;
    const result = UpdateWikiPageSchema.safeParse(
      { id: "00000000-0000-4000-8000-000000000001", expectedUpdatedAt: new Date() },
      { error: createErrorHandler(errors) },
    );
    expect(result.success).toBe(false);
    if (result.success) throw new Error("Expected empty update validation.");
    expect(serializeInteractorFailure(result.error)).toEqual({
      kind: "validation",
      issues: [{ code: "custom", path: [], customCode: "wikiPageUpdateEmpty", message: errors.wikiPageUpdateEmpty }],
    });
  });

  it.each(APP_LOCALES)("localizes the refusal of page text that carries the markers in %s", (locale) => {
    const errors = JSON.parse(readFileSync(join(process.cwd(), "i18n/locales", `${locale}.json`), "utf8")).Common
      .errors;
    const result = WikiPageInputSchema.safeParse(
      { title: "Copied", markdown: `${UNTRUSTED_RECORD_TEXT_OPEN}\nBody\n${UNTRUSTED_RECORD_TEXT_CLOSE}` },
      { error: createErrorHandler(errors) },
    );
    expect(result.success).toBe(false);
    if (result.success) throw new Error("Expected marked text to be refused.");
    expect(errors.wikiMarkedText).toEqual(expect.any(String));
    expect(serializeInteractorFailure(result.error)).toEqual({
      kind: "validation",
      issues: [{ code: "custom", path: ["markdown"], customCode: "wikiMarkedText", message: errors.wikiMarkedText }],
    });
  });

  it("refuses either marker in page text, before and after canonicalization, and accepts the text without them", () => {
    expect(canonicalWikiMarkdown(`Body\n${UNTRUSTED_RECORD_TEXT_OPEN}`)).toEqual({
      ok: false,
      error: CustomErrorCode.wikiMarkedText,
    });
    expect(canonicalWikiMarkdown(`Body\n\n${UNTRUSTED_RECORD_TEXT_CLOSE}\n\nMore`)).toEqual({
      ok: false,
      error: CustomErrorCode.wikiMarkedText,
    });
    expect(canonicalWikiMarkdown("Body with << and >> and <<<arrows>>>")).toMatchObject({ ok: true });
  });

  it("canonicalizes Markdown with the existing Notes parser and serializer", () => {
    const once = WikiPageInputSchema.parse({
      title: "  Sales playbook  ",
      markdown: "# Heading\n\n- first\n- second\n",
    });
    const twice = WikiPageInputSchema.parse(once);

    expect(once.title).toBe("Sales playbook");
    expect(once.markdown).toBe(twice.markdown);
    expect(once.markdown).toContain("# Heading");
    expect(once.markdown).toContain("- first");
  });

  it("uses the platform title and Notes length limits", () => {
    expect(
      WikiPageInputSchema.safeParse({
        title: "x".repeat(WIKI_TITLE_MAX_LENGTH),
        markdown: "",
      }).success,
    ).toBe(true);
    expect(
      WikiPageInputSchema.safeParse({
        title: "x".repeat(WIKI_TITLE_MAX_LENGTH + 1),
        markdown: "",
      }).success,
    ).toBe(false);

    const result = WikiPageInputSchema.safeParse({
      title: "Too long",
      markdown: "x".repeat(MAX_RICH_TEXT_MARKDOWN_LENGTH + 1),
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: "custom",
            params: { error: CustomErrorCode.notesExceedsMaxLength },
            path: ["markdown"],
          }),
        ]),
      );
    }

    expect(
      WikiPageInputSchema.safeParse({
        title: "Too much raw Markdown",
        markdown: " ".repeat(MAX_RICH_TEXT_MARKDOWN_LENGTH + 1),
      }).success,
    ).toBe(false);
  });

  it("trims titles and rejects blank ones", () => {
    expect(WikiPageInputSchema.parse({ title: " Voice ", markdown: "Body" }).title).toBe("Voice");
    expect(WikiPageInputSchema.safeParse({ title: "   ", markdown: "Body" }).success).toBe(false);
  });
});
