"use client";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { FormAccentColor } from "@/components/forms/form-accent-color";
import { FormInput } from "@/components/forms/form-input";
import { FormSelect } from "@/components/forms/form-select";
import { FormSwitch } from "@/components/forms/form-switch";
import { BrandImageField } from "@/components/forms/brand-image-field";
import { useRootStore } from "@/core/stores/root-store.provider";
import {
  BOOKING_CUSTOM_NAME_MAX_CHARS,
  BOOKING_IMAGE_SHOWN,
  BOOKING_NAME_SHOWN,
  type BookingImageShownKind,
  type BookingNameShownKind,
} from "@/ee/calendar/booking.schema";

export const BookingAppearanceFields = observer(function BookingAppearanceFields() {
  const t = useTranslations();
  const store = useRootStore().bookingLinkModalStore;
  const { form, setup } = store;
  const locked = store.isReadOnly;
  const workspaceAccent = setup.brand?.accentColor ?? null;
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

  return (
    <section aria-labelledby="booking-appearance-title" className="flex flex-col gap-4" data-booking-appearance="">
      <h3 className="pt-2 text-sm font-semibold" id="booking-appearance-title">
        {t("Booking.appearance.title")}
      </h3>

      <div className="grid gap-3 sm:grid-cols-2">
        <FormSelect
          id="nameShown"
          items={BOOKING_NAME_SHOWN.map((value) => ({ value, label: nameLabels[value] }))}
          label={t("Booking.appearance.nameShown")}
        />

        <FormSelect
          id="imageShown"
          items={BOOKING_IMAGE_SHOWN.map((value) => ({ value, label: imageLabels[value] }))}
          label={t("Booking.appearance.imageShown")}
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
        <BrandImageField
          disabled={locked}
          emptyLabel={t("Booking.appearance.uploadEmpty")}
          idPrefix="booking-image"
          label={t("Booking.appearance.uploadLabel")}
          name={t("Booking.appearance.uploadLabel")}
          src={form.imagePreviewUrl || null}
          uploadLabel={t("Booking.appearance.upload")}
          onPick={(base64, file) => store.setImage(base64, `data:${file.type || "image/png"};base64,${base64}`)}
          onRemove={() => store.removeImage()}
        />
      ) : null}

      <FormAccentColor
        containerClassName="w-48"
        editable={!locked}
        fallbackColor={workspaceAccent}
        hint={form.accentColor.trim() ? t("Booking.appearance.accentOwn") : t("Booking.appearance.accentWorkspace")}
        id="accentColor"
        idPrefix="booking-accent"
        label={t("Booking.appearance.accent")}
        placeholder={workspaceAccent ?? "#"}
      />

      <div aria-labelledby="booking-show-on-page" className="flex flex-col gap-2" role="group">
        <p className="text-sm" id="booking-show-on-page">
          {t("Booking.appearance.showOnPage")}
        </p>

        <FormSwitch id="showDuration" inputId="booking-show-duration" label={t("Booking.appearance.showDuration")} />

        <FormSwitch id="showVideo" inputId="booking-show-video" label={t("Booking.appearance.showVideo")} />

        {form.withVideo ? null : (
          <p className="text-xs text-muted-foreground">{t("Booking.appearance.showVideoOff")}</p>
        )}
      </div>
    </section>
  );
});
