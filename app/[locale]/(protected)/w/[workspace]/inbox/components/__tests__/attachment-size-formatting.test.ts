import { describe, expect, it } from "vitest";

import type { RootStore } from "@/core/stores/root.store";

import { IntlStore } from "@/core/stores/intl.store";
import { fileSizeLabel } from "@/core/utils/format-bytes";
import { Locale } from "@/generated/prisma";

import { attachmentSubtitle } from "../attachment-classify";

describe("attachment size formatting", () => {
  it("writes the number in the reader's language", () => {
    expect(fileSizeLabel(8_596_329, "de")).toBe("8,2 MB");
    expect(fileSizeLabel(1_852_807, "de")).toBe("1,8 MB");
    expect(fileSizeLabel(15 * 1024 * 1024, "de")).toBe("15 MB");
    expect(fileSizeLabel(2048, "en")).toBe("2 KB");
    expect(fileSizeLabel(0, "en")).toBe("0 B");
  });

  it("writes the units that French uses", () => {
    expect([443, 2253, 8_596_329, 60 * 1024 ** 3].map((bytes) => fileSizeLabel(bytes, "fr"))).toEqual([
      "443 o",
      "2,2 Ko",
      "8,2 Mo",
      "60 Go",
    ]);
  });

  it("takes the unit from the language and the number from the chosen format", () => {
    const store = new IntlStore({
      localeStore: { locale: "fr" },
      userStore: { user: { formattingLocale: Locale.en } },
    } as unknown as RootStore);

    expect(store.formatFileSize(8_596_329)).toBe("8.2 Mo");
  });

  it("adds the size to the kind of the file, and nothing where the size is unknown", () => {
    const t = (key: string) => key;
    const input = { mime: "application/pdf", fileName: "invoice.pdf", size: 8_596_329 };
    const german = (bytes: number) => fileSizeLabel(bytes, "de");

    expect(attachmentSubtitle(t, input, german)).toBe("FileTypes.pdf · 8,2 MB");
    expect(attachmentSubtitle(t, { ...input, size: null }, german)).toBe("FileTypes.pdf");
  });
});
