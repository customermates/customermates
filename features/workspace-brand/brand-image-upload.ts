import type { Locale } from "@/generated/prisma";
import type { BrandLogoWrite } from "./workspace-brand.repo";

import { randomBytes } from "node:crypto";

import { fail } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { fileSizeLabel } from "@/core/utils/format-bytes";
import { resolveUserLocale } from "@/i18n/user-locale";

import { BRAND_LOGO_MAX_BYTES, sniffBrandLogoType } from "./brand-image";

export function decodeBrandImage(
  base64: string,
  field: string,
  user: { displayLanguage: Locale | null },
): { image: BrandLogoWrite } | { failure: ReturnType<typeof fail> } {
  const bytes = new Uint8Array(Buffer.from(base64, "base64"));
  if (bytes.length > BRAND_LOGO_MAX_BYTES) {
    return {
      failure: fail(CustomErrorCode.recordFileTooLarge, [field], {
        limit: fileSizeLabel(BRAND_LOGO_MAX_BYTES, resolveUserLocale(user)),
      }),
    };
  }
  const type = sniffBrandLogoType(bytes);
  if (!type) return { failure: fail(CustomErrorCode.recordFileContentInvalid, [field]) };
  return { image: { bytes, type, key: randomBytes(24).toString("base64url") } };
}
