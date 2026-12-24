import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import type * as LocaleRegistry from "@/i18n/locale-registry";
import { CustomErrorCode } from "../validation.types";

const registry = vi.hoisted(() => ({
  locale: "en",
  validationTagFor: vi.fn((locale: string) => locale),
}));

vi.mock("next-intl/server", () => ({
  getLocale: vi.fn(() => Promise.resolve(registry.locale)),
  getTranslations: vi.fn(() => {
    const locale = registry.locale;
    const translate = (key: string, values?: Record<string, number>) =>
      values ? `${locale}:${key}:${JSON.stringify(values)}` : `${locale}:${key}`;
    return Promise.resolve(Object.assign(translate, { raw: (key: string) => `${locale}:${key}` }));
  }),
}));

vi.mock("@/i18n/locale-registry", async (importOriginal) => {
  const actual = await importOriginal<typeof LocaleRegistry>();
  return { ...actual, validationTagFor: registry.validationTagFor };
});

import { getTranslations } from "next-intl/server";

import { ConnectedAccountEmailSchema, defaultEmailSettings } from "@/ee/messaging/email-settings";
import { getTranslator } from "@/i18n/get-translator";
import { APP_LOCALES, LOCALE_REGISTRY } from "@/i18n/locale-registry";
import { getZodParseContext } from "../zod-error-map-server";

afterEach(() => {
  registry.locale = "en";
  z.config(z.locales.en());
  vi.clearAllMocks();
});

describe("getZodParseContext", () => {
  it.each(APP_LOCALES)("loads the built-in fallback messages for %s", async (locale) => {
    registry.locale = locale;
    const schema = z.string();
    const localized = schema.safeParse(5, await getZodParseContext());
    const expected = schema.safeParse(5, {
      error: z.locales[LOCALE_REGISTRY[locale].validationTag]().localeError,
    });

    expect(registry.validationTagFor).toHaveBeenCalledWith(locale);
    expect(localized.success).toBe(false);
    expect(expected.success).toBe(false);
    expect(localized.error?.issues).toEqual(expected.error?.issues);
  });

  it.each(["unsupported", "constructor", "__proto__"])("rejects an unsupported validation tag: %s", async (tag) => {
    registry.validationTagFor.mockReturnValueOnce(tag);

    await expect(getZodParseContext()).rejects.toThrow("Unsupported Zod validation locale");
  });

  it.each(APP_LOCALES)("localizes email colour validation for %s fields and toasts", async (locale) => {
    registry.locale = locale;
    const settings = defaultEmailSettings();
    settings.appearance.linkHex = "#zzzzzz";
    const result = ConnectedAccountEmailSchema.safeParse({ signature: "", settings }, await getZodParseContext());

    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues).toEqual([
      expect.objectContaining({
        path: ["settings", "appearance", "linkHex"],
        message: `${locale}:Common.errors.emailLinkColourInvalid`,
      }),
    ]);
  });

  it.each(APP_LOCALES)("uses application copy for common %s format errors", async (locale) => {
    registry.locale = locale;
    const context = await getZodParseContext();

    const email = z.email().safeParse("not-an-email", context);
    const url = z.url().safeParse("://", context);

    expect(email.success).toBe(false);
    expect(url.success).toBe(false);
    if (!email.success) expect(email.error.issues[0].message).toBe(`${locale}:Common.errors.invalidEmail`);
    if (!url.success) expect(url.error.issues[0].message).toBe(`${locale}:Common.errors.invalidUrl`);
  });

  it.each(APP_LOCALES)("reports an empty %s id as blank instead of an invalid UUID", async (locale) => {
    registry.locale = locale;
    const context = await getZodParseContext();

    const blank = z
      .object({ name: z.string(), services: z.array(z.object({ serviceId: z.uuid(), quantity: z.number() })) })
      .safeParse({ name: "Deal", services: [{ serviceId: "", quantity: 1 }] }, context);
    const malformed = z.uuid().safeParse("not-a-uuid", context);

    expect(blank.success).toBe(false);
    if (!blank.success) {
      expect(blank.error.issues).toEqual([
        expect.objectContaining({
          path: ["services", 0, "serviceId"],
          message: `${locale}:Common.errors.mustNotBeBlank`,
        }),
      ]);
    }
    expect(malformed.success).toBe(false);
    if (!malformed.success) expect(malformed.error.issues[0].message).not.toContain("Common.errors");
  });

  it("loads the registry-selected Zod locale without mutating global configuration", async () => {
    registry.locale = "de";
    const context = await getZodParseContext();

    expect(registry.validationTagFor).toHaveBeenCalledWith("de");

    const localized = z.string().safeParse(5, context);
    expect(localized.success).toBe(false);
    if (!localized.success) expect(localized.error.issues[0].message).toContain("erwartet");

    const global = z.string().safeParse(5);
    expect(global.success).toBe(false);
    if (!global.success) expect(global.error.issues[0].message).toContain("expected");
  });

  it("keeps concurrent custom-error translations isolated per request", async () => {
    registry.locale = "en";
    const englishContext = await getZodParseContext();
    registry.locale = "de";
    const germanContext = await getZodParseContext();
    const schema = z.string().superRefine(async (_value, ctx) => {
      await Promise.resolve();
      ctx.addIssue({ code: "custom", params: { error: CustomErrorCode.generic } });
    });

    const [english, german] = await Promise.all([
      schema.safeParseAsync("value", englishContext),
      schema.safeParseAsync("value", germanContext),
    ]);

    expect(english.success).toBe(false);
    expect(german.success).toBe(false);
    if (!english.success) expect(english.error.issues[0].message).toBe("en:Common.errors.generic");
    if (!german.success) expect(german.error.issues[0].message).toBe("de:Common.errors.generic");
  });
});

describe("the words at a field", () => {
  const LIMITS: { name: string; schema: z.ZodType; input: unknown }[] = [
    { name: "a short text", schema: z.string().min(10), input: "Hello" },
    { name: "a long text", schema: z.string().max(3), input: "Hello" },
    { name: "a small number", schema: z.number().min(2), input: 1 },
    { name: "a large number", schema: z.number().max(30), input: 31 },
    { name: "a number on the excluded lower end", schema: z.number().gt(0), input: 0 },
    { name: "a number on the excluded upper end", schema: z.number().lt(100), input: 100 },
    { name: "an empty list", schema: z.array(z.string()).min(1), input: [] },
    { name: "a long list", schema: z.array(z.string()).max(2), input: ["a", "b", "c"] },
    { name: "a number with decimal places", schema: z.number().int(), input: 2.5 },
  ];
  const BLANKS: { name: string; schema: z.ZodType; input: unknown }[] = [
    { name: "a required text", schema: z.string().min(1), input: "" },
    { name: "a longer text", schema: z.string().min(10), input: "" },
    { name: "a missing text", schema: z.string(), input: undefined },
    { name: "a choice nobody made", schema: z.enum(["one", "many"]), input: null },
    { name: "an emptied choice", schema: z.enum(["one", "many"]), input: "" },
    { name: "an emptied number", schema: z.number(), input: Number.NaN },
    { name: "a missing number", schema: z.number().int(), input: undefined },
    { name: "a date", schema: z.iso.date(), input: "" },
  ];
  const LEFT_OUT: { name: string; schema: z.ZodType }[] = [
    { name: "choice", schema: z.enum(["one", "many"]) },
    { name: "list", schema: z.array(z.string()) },
    { name: "object", schema: z.object({ id: z.string() }) },
    { name: "yes or no", schema: z.boolean() },
  ];

  function sentenceOfTheValidator(locale: LocaleRegistry.AppLocale, schema: z.ZodType, input: unknown) {
    const error = z.locales[LOCALE_REGISTRY[locale].validationTag]().localeError;
    return schema.safeParse(input, { error }).error?.issues[0]?.message;
  }

  async function wordsFor(locale: LocaleRegistry.AppLocale, schema: z.ZodType, input: unknown) {
    registry.locale = locale;
    vi.mocked(getTranslations).mockResolvedValueOnce((await getTranslator(locale)) as never);
    return schema.safeParse(input, await getZodParseContext()).error?.issues[0]?.message;
  }

  it("says in English how much is needed", async () => {
    const words: unknown[] = [];
    for (const { schema, input } of LIMITS) words.push(await wordsFor("en", schema, input));

    expect(words).toEqual([
      "Use at least 10 characters.",
      "Use at most 3 characters.",
      "Enter 2 or more.",
      "Enter 30 or less.",
      "Enter a number greater than 0.",
      "Enter a number less than 100.",
      "Add at least one entry.",
      "Keep at most 2 entries.",
      "Enter a whole number.",
    ]);
  });

  it.each(APP_LOCALES.flatMap((locale) => LIMITS.map((limit) => ({ locale, ...limit }))))(
    "words $name in $locale itself",
    async ({ locale, schema, input }) => {
      const words = await wordsFor(locale, schema, input);

      expect(words).toMatch(/^\p{Lu}[^{}<>=]+\.$/u);
      expect(words).not.toBe(sentenceOfTheValidator(locale, schema, input));
    },
  );

  it.each(APP_LOCALES.flatMap((locale) => BLANKS.map((blank) => ({ locale, ...blank }))))(
    "says that $name must not be blank in $locale",
    async ({ locale, schema, input }) => {
      const messages = (await getTranslator(locale)).raw("Common.errors.mustNotBeBlank") as string;

      await expect(wordsFor(locale, schema, input)).resolves.toBe(messages);
    },
  );

  it.each(APP_LOCALES.flatMap((locale) => LEFT_OUT.map((value) => ({ locale, ...value }))))(
    "tells a caller in $locale what belongs into a $name that was left out",
    async ({ locale, schema }) => {
      const sentence = sentenceOfTheValidator(locale, schema, undefined);

      expect(sentence).toBeTruthy();
      await expect(wordsFor(locale, schema, undefined)).resolves.toBe(sentence);
    },
  );
});

describe("outside a request scope", () => {
  it("falls back to the default locale instead of throwing", async () => {
    const { getLocale, getTranslations } = await import("next-intl/server");
    vi.mocked(getLocale).mockRejectedValueOnce(new Error("`getLocale` is not supported in Client Components"));
    vi.mocked(getTranslations).mockRejectedValueOnce(new Error("no request scope"));

    const context = await getZodParseContext();
    const result = z.string().email().safeParse("not-an-email", context);

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBeTruthy();
  });
});
