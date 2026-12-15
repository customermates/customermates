"use client";

import { useTranslations } from "next-intl";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useRootStore } from "@/core/stores/root-store.provider";
import { emojiFlag } from "@/core/utils/emoji-flag";
import { flagImageSrc } from "@/core/utils/flag-image";

type Props = {
  countryKey: string;
  label: string;
  size?: "sm" | "md";
};

export function FormAutocompleteCountryItem({ countryKey, label, size = "md" }: Props) {
  const t = useTranslations();
  const { appMode } = useRootStore();

  return (
    <div className="flex w-full gap-2 items-center justify-start">
      <Avatar className={size === "sm" ? "size-3" : "size-5"}>
        {appMode !== "self-hosted" && (
          <AvatarImage
            alt={t("Common.imageAlt.countryFlag", { country: label })}
            className="rounded-[inherit] object-cover"
            src={flagImageSrc(countryKey)}
          />
        )}

        <AvatarFallback
          aria-hidden
          className="bg-transparent text-[0.75em]"
          delayMs={appMode === "self-hosted" ? undefined : 600}
        >
          {emojiFlag(countryKey)}
        </AvatarFallback>
      </Avatar>

      <span className="truncate">{label}</span>
    </div>
  );
}
