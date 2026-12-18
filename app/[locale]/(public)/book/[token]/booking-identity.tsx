"use client";

import type { BookingIdentity, BookingVideoShown } from "@/ee/calendar/booking.schema";

import { useTranslations } from "next-intl";

import { Avatar } from "@/components/ui/avatar";
import { cn } from "@/core/utils/cn";

export function BookingIdentityHeader({ identity, className }: { identity: BookingIdentity; className?: string }) {
  const { image, primary, secondary } = identity;
  if (!image && !primary) return null;

  return (
    <div className={cn("flex min-w-0 items-center gap-3", className)} data-booking-identity="">
      {image?.kind === "image" ? (
        // eslint-disable-next-line @next/next/no-img-element -- logos and profile photos come from this app's image routes or the sign-in provider, which next/image does not allow
        <img
          alt={image.alt}
          className={
            image.shape === "photo"
              ? "size-10 shrink-0 rounded-full object-cover"
              : "max-h-10 w-auto max-w-40 shrink-0 rounded-md object-contain"
          }
          data-booking-image={image.shape}
          decoding="async"
          src={image.url}
        />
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

const VIDEO_PRODUCTS = { google: "Google Meet", outlook: "Microsoft Teams" } as const;
