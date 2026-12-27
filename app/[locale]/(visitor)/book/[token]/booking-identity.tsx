"use client";

import type { BookingIdentity, BookingVideoShown } from "@/ee/calendar/booking.schema";

import { useTranslations } from "next-intl";

import { BrandLogo } from "@/components/shared/brand-logo";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/core/utils/cn";
import { initialsFor } from "@/core/utils/initials";

const VIDEO_PRODUCTS = { google: "Google Meet", outlook: "Microsoft Teams" } as const;

export function BookingIdentityHeader({ identity, className }: { identity: BookingIdentity; className?: string }) {
  const { image, primary, secondary } = identity;
  if (!image && !primary) return null;

  return (
    <div className={cn("flex min-w-0 items-center gap-3", className)} data-booking-identity="">
      {image?.kind === "image" && image.shape === "logo" ? (
        <BrandLogo className="max-h-10" data-booking-image="logo" name={image.alt} src={image.url} />
      ) : null}

      {image?.kind === "image" && image.shape === "photo" ? (
        <Avatar className="size-10 rounded-full text-sm" data-booking-image="photo">
          <AvatarImage alt={image.alt} className="object-cover" src={image.url} />

          <AvatarFallback>{initialsFor(image.alt)}</AvatarFallback>
        </Avatar>
      ) : null}

      {image?.kind === "initials" ? (
        <Avatar aria-hidden className="size-10 rounded-full text-sm" data-booking-image="initials" name={image.name} />
      ) : null}

      {primary ? (
        <div className="min-w-0 leading-tight">
          <p className="truncate text-sm font-medium text-foreground" data-booking-name="">
            {primary}
          </p>

          {secondary ? <p className="truncate text-sm text-muted-foreground">{secondary}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

export function useVideoLabel() {
  const t = useTranslations();

  return (video: BookingVideoShown) =>
    video === "google" || video === "outlook"
      ? VIDEO_PRODUCTS[video]
      : video === "video"
        ? t("PublicBooking.video")
        : null;
}
