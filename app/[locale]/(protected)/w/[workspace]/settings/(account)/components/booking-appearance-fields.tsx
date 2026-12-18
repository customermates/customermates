"use client";

import type { ChangeEvent } from "react";

import { useEffect, useRef, useState } from "react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { FormInput } from "@/components/forms/form-input";
import { FormSelect } from "@/components/forms/form-select";
import { BrandLogo } from "@/components/shared/brand-logo";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { runUserAction } from "@/core/errors/report-application-error";
import { useRootStore } from "@/core/stores/root-store.provider";
import {
  BOOKING_CUSTOM_NAME_MAX_CHARS,
  BOOKING_IMAGE_SHOWN,
  BOOKING_NAME_SHOWN,
  type BookingImageShownKind,
  type BookingNameShownKind,
} from "@/ee/calendar/booking.schema";
import { isBrandColor } from "@/features/workspace-brand/brand-color";
import { BRAND_LOGO_TYPES, type BrandLogoRefusal, brandLogoRefusal } from "@/features/workspace-brand/brand-image";

const BASE64_CHUNK_BYTES = 0x8000;

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += BASE64_CHUNK_BYTES)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + BASE64_CHUNK_BYTES));
  return btoa(binary);
}

export const BookingAppearanceFields = observer(function BookingAppearanceFields() {
  const t = useTranslations();
  const store = useRootStore().bookingLinkModalStore;
  const { form, setup } = store;
  const locked = store.isReadOnly;
  const fileInput = useRef<HTMLInputElement>(null);
  const [imageProblem, setImageProblem] = useState<BrandLogoRefusal | null>(null);
  const accent = form.accentColor.trim().toLowerCase();
  const accentValid = accent === "" || isBrandColor(accent);
  const workspaceAccent = setup.brand?.accentColor ?? null;
  const [standardColor, setStandardColor] = useState("");
  const nameLabels: Record<BookingNameShownKind, string> = {
    host: t("Booking.appearance.name.host"),
    workspace: t("Booking.appearance.name.workspace"),
    hostAndWorkspace: t("Booking.appearance.name.hostAndWorkspace"),
    custom: t("Booking.appearance.name.custom"),
    none: t("Booking.appearance.name.none"),
  };
  const imageLabels: Record<BookingImageShownKind, string> = {
    workspaceLogo: t("Booking.appearance.image.workspaceLogo"),
    hostPhoto: t("Booking.appearance.image.hostPhoto"),
    uploaded: t("Booking.appearance.image.uploaded"),
    initials: t("Booking.appearance.image.initials"),
    none: t("Booking.appearance.image.none"),
  };

  useEffect(() => {
    const primary = getComputedStyle(document.documentElement).getPropertyValue("--primary").trim().toLowerCase();
    if (isBrandColor(primary)) setStandardColor(primary);
  }, []);

  const chooseImage = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    runUserAction(async () => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const refusal = brandLogoRefusal(bytes);
      setImageProblem(refusal);
      if (refusal) return;
      const base64 = toBase64(bytes);
      store.setImage(base64, `data:${file.type || "image/png"};base64,${base64}`);
    });
  };

  return (
    <fieldset className="flex flex-col gap-4" data-booking-appearance="">
      <legend className="pb-1 text-sm font-semibold">{t("Booking.appearance.title")}</legend>

      <div className="grid gap-3 sm:grid-cols-2">
        <FormSelect
          id="nameShown"
          items={BOOKING_NAME_SHOWN.map((value) => ({ value, label: nameLabels[value] }))}
          label={t("Booking.appearance.nameShown")}
          value={form.nameShown}
          onValueChange={(value) => store.onChange("nameShown", value)}
        />

        <FormSelect
          id="imageShown"
          items={BOOKING_IMAGE_SHOWN.map((value) => ({ value, label: imageLabels[value] }))}
          label={t("Booking.appearance.imageShown")}
          value={form.imageShown}
          onValueChange={(value) => store.onChange("imageShown", value)}
        />
      </div>

      {form.nameShown === "custom" ? (
        <FormInput
          required
          showErrorMessage
          id="customName"
          label={t("Booking.appearance.customName")}
          maxLength={BOOKING_CUSTOM_NAME_MAX_CHARS}
        />
      ) : null}

      {form.imageShown === "uploaded" || form.imagePreviewUrl ? (
        <div className="flex flex-col gap-1.5" data-booking-image-field="">
          <Label htmlFor="booking-image-input">{t("Booking.appearance.uploadLabel")}</Label>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex h-12 min-w-12 items-center justify-center rounded-md border border-dashed border-border px-2">
              {form.imagePreviewUrl ? (
                <BrandLogo name={t("Booking.appearance.uploadLabel")} src={form.imagePreviewUrl} />
              ) : (
                <span className="text-xs text-subdued">{t("Booking.appearance.uploadEmpty")}</span>
              )}
            </div>

            <input
              ref={fileInput}
              accept={BRAND_LOGO_TYPES.join(",")}
              aria-describedby="booking-image-hint"
              className="sr-only"
              disabled={locked}
              id="booking-image-input"
              tabIndex={-1}
              type="file"
              onChange={chooseImage}
            />

            <Button
              data-booking-image-upload=""
              disabled={locked}
              size="sm"
              variant="secondary"
              onClick={() => fileInput.current?.click()}
            >
              {t("Booking.appearance.upload")}
            </Button>

            {form.imagePreviewUrl ? (
              <Button disabled={locked} size="sm" variant="ghost" onClick={() => store.removeImage()}>
                {t("Common.actions.remove")}
              </Button>
            ) : null}
          </div>

          <span className="text-xs text-subdued" id="booking-image-hint">
            {t("Workspaces.branding.logoHint")}
          </span>

          {imageProblem ? (
            <p className="text-xs text-destructive" role="alert">
              {imageProblem === "tooLarge"
                ? t("Workspaces.branding.logoTooLarge")
                : t("Workspaces.branding.logoUnsupported")}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-end gap-2">
          <FormInput
            aria-describedby={accentValid ? "booking-accent-hint" : "booking-accent-error"}
            aria-invalid={!accentValid}
            autoComplete="off"
            className="font-mono"
            containerClassName="w-48"
            endContent={
              <input
                aria-label={t("Workspaces.branding.accentPicker")}
                className="size-9 shrink-0 cursor-pointer rounded-md border border-input bg-input-background p-1 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={locked || store.isLoading}
                type="color"
                value={isBrandColor(accent) ? accent : (workspaceAccent ?? standardColor)}
                onChange={(event) => store.onChange("accentColor", event.target.value)}
              />
            }
            id="accentColor"
            inputId="booking-accent"
            label={t("Booking.appearance.accent")}
            maxLength={7}
            placeholder={workspaceAccent ?? "#"}
            spellCheck={false}
          />

          {accent !== "" && !locked ? (
            <Button variant="ghost" onClick={() => store.onChange("accentColor", "")}>
              {t("Booking.appearance.accentReset")}
            </Button>
          ) : null}
        </div>

        {accentValid ? (
          <span className="text-xs text-subdued" id="booking-accent-hint">
            {accent ? t("Booking.appearance.accentOwn") : t("Booking.appearance.accentWorkspace")}
          </span>
        ) : (
          <p className="text-xs text-destructive" id="booking-accent-error" role="alert">
            {t("Common.errors.emailLinkColourInvalid")}
          </p>
        )}
      </div>

      <div aria-labelledby="booking-show-on-page" className="flex flex-col gap-2" role="group">
        <p className="text-sm" id="booking-show-on-page">
          {t("Booking.appearance.showOnPage")}
        </p>

        <label className="flex min-h-8 items-center gap-2 text-sm" htmlFor="booking-show-duration">
          <Checkbox
            checked={form.showDuration}
            disabled={locked}
            id="booking-show-duration"
            onCheckedChange={(checked) => store.onChange("showDuration", checked === true)}
          />

          {t("Booking.appearance.showDuration")}
        </label>

        <label className="flex min-h-8 items-center gap-2 text-sm" htmlFor="booking-show-video">
          <Checkbox
            checked={form.showVideo}
            disabled={locked}
            id="booking-show-video"
            onCheckedChange={(checked) => store.onChange("showVideo", checked === true)}
          />

          {t("Booking.appearance.showVideo")}

          {form.withVideo ? null : (
            <span className="text-xs text-muted-foreground">{t("Booking.appearance.showVideoOff")}</span>
          )}
        </label>
      </div>
    </fieldset>
  );
});
