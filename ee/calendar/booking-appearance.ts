import type { StoredBrand } from "@/features/workspace-brand/workspace-brand.repo";
import type { WorkspaceBrand } from "@/features/workspace-brand/workspace-brand.schema";
import type { BookingIdentity, BookingImage, BookingImageShownKind, BookingNameShownKind } from "./booking.schema";
import type { BookingRow } from "./booking-reservation.repo";

import { stripControlCharacters } from "@/core/utils/strip-control-characters";
import { isBrandColor } from "@/features/workspace-brand/brand-color";
import { brandLogoUrl } from "@/features/workspace-brand/workspace-brand.schema";

export type BookingAppearance = {
  nameShown: BookingNameShownKind;
  customName: string | null;
  imageShown: BookingImageShownKind;
  imageKey: string | null;
  accentColor: string | null;
};

export type BookingIdentitySource = BookingAppearance & {
  hostName: string;
  hostAvatarUrl: string | null;
  workspaceName: string | null;
  brand: StoredBrand | null;
  team: boolean;
  imageUrl?: string | null;
  logoUrl?: string | null;
};

export const DEFAULT_BOOKING_APPEARANCE: BookingAppearance = {
  nameShown: "hostAndWorkspace",
  customName: null,
  imageShown: "workspaceLogo",
  imageKey: null,
  accentColor: null,
};

export function bookingImageUrl(imageKey: string): string {
  return `/api/booking/image/${imageKey}`;
}

function clean(value: string | null | undefined): string | null {
  const text = stripControlCharacters(value ?? "").trim();
  return text || null;
}

export function safeImageUrl(value: string | null | undefined): string | null {
  const url = value?.trim();
  if (!url) return null;
  if (url.startsWith("/") && !url.startsWith("//")) return url;

  return /^https:\/\/[^\s"'<>]+$/iu.test(url) ? url : null;
}

function names(source: BookingIdentitySource): { primary: string | null; secondary: string | null } {
  const host = clean(source.hostName);
  const workspace = clean(source.workspaceName);
  switch (source.nameShown) {
    case "none":
      return { primary: null, secondary: null };
    case "custom":
      return { primary: clean(source.customName) ?? workspace ?? host, secondary: null };
    case "workspace":
      return { primary: workspace ?? host, secondary: null };
    case "host":
      return { primary: source.team ? (workspace ?? host) : (host ?? workspace), secondary: null };
    case "hostAndWorkspace":
      if (source.team || !host) return { primary: workspace ?? host, secondary: null };
      return { primary: host, secondary: workspace && workspace !== host ? workspace : null };
  }
}

function image(source: BookingIdentitySource, initialsOf: string): BookingImage | null {
  const initials: BookingImage = { kind: "initials", name: initialsOf };
  const logo = source.logoUrl ?? (source.brand?.logoKey ? brandLogoUrl(source.brand.logoKey) : null);
  const uploaded = source.imageUrl ?? (source.imageKey ? bookingImageUrl(source.imageKey) : null);
  const workspace = clean(source.workspaceName) ?? initialsOf;
  switch (source.imageShown) {
    case "none":
      return null;
    case "initials":
      return initials;
    case "uploaded":
      return uploaded ? { kind: "image", url: uploaded, shape: "logo", alt: initialsOf } : initials;
    case "hostPhoto": {
      const photo = source.team ? null : safeImageUrl(source.hostAvatarUrl);
      if (photo) return { kind: "image", url: photo, shape: "photo", alt: clean(source.hostName) ?? initialsOf };
      return source.team && logo ? { kind: "image", url: logo, shape: "logo", alt: workspace } : initials;
    }
    case "workspaceLogo":
      return logo ? { kind: "image", url: logo, shape: "logo", alt: workspace } : initials;
  }
}

export function bookingIdentity(source: BookingIdentitySource): BookingIdentity {
  const { primary, secondary } = names(source);
  const initialsOf = primary ?? clean(source.workspaceName) ?? clean(source.hostName) ?? "?";

  return { primary, secondary, image: image(source, initialsOf) };
}

export function bookingRowIdentity(
  booking: Pick<BookingRow, "appearance" | "hostName" | "hostAvatarUrl" | "workspaceName" | "brand">,
): BookingIdentity {
  return bookingIdentity({
    ...booking.appearance,
    hostName: booking.hostName,
    hostAvatarUrl: booking.hostAvatarUrl,
    workspaceName: booking.workspaceName,
    brand: booking.brand,
    team: false,
  });
}

export function bookingIdentityLabel(identity: BookingIdentity, fallback: string): string {
  const parts = [identity.primary, identity.secondary].filter((part): part is string => Boolean(part));

  return parts.length ? parts.join(" · ") : fallback;
}

export function bookingAccentColor(appearance: Pick<BookingAppearance, "accentColor">, brand: StoredBrand | null) {
  if (isBrandColor(appearance.accentColor)) return appearance.accentColor;

  return isBrandColor(brand?.accentColor) ? brand.accentColor : null;
}

export function bookingBrand(appearance: BookingAppearance, brand: StoredBrand | null): WorkspaceBrand | null {
  const accentColor = bookingAccentColor(appearance, brand);
  const logoUrl = brand?.logoKey ? brandLogoUrl(brand.logoKey) : null;
  if (!accentColor && !logoUrl) return null;

  return { accentColor, logoUrl };
}
