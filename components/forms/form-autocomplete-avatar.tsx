"use client";

import type { ComponentProps } from "react";
import { useTranslations } from "next-intl";

import { Avatar } from "@/components/ui/avatar";
import { AppChip } from "@/components/chip/app-chip";
import { memberName } from "@/core/utils/member-name";

import { FormAutocomplete } from "./form-autocomplete";
import { FormAutocompleteItem } from "./form-autocomplete-item";

type MultiSelectAvatarItem = {
  id: string;
  firstName: string;
  lastName: string;
  avatarUrl?: string | null | undefined;
};

type Props = Omit<ComponentProps<typeof FormAutocomplete<MultiSelectAvatarItem>>, "renderValue" | "children"> & {
  onChipClick?: (key: string) => void;
};

export function FormAutocompleteAvatar({ items = [], onChipClick, ...props }: Props) {
  const t = useTranslations();
  return (
    <FormAutocomplete<MultiSelectAvatarItem>
      items={items}
      renderValue={(rendered) =>
        rendered.map((item) => (
          <AppChip
            key={String(item.key ?? (item.data ? item.data.id : ""))}
            startContent={
              <Avatar name={[item.data?.firstName, item.data?.lastName]} size="sm" src={item.data?.avatarUrl} />
            }
          >
            {memberName(item.data ?? {}) || t("Common.inputs.unavailableSelection")}
          </AppChip>
        ))
      }
      onChipClick={onChipClick}
      {...props}
    >
      {(item) =>
        FormAutocompleteItem({
          textValue: memberName(item),

          children: (
            <div className="flex items-center">
              <Avatar className="mr-3" name={[item.firstName, item.lastName]} size="sm" src={item.avatarUrl} />

              <span className="block truncate">{memberName(item)}</span>
            </div>
          ),
        })
      }
    </FormAutocomplete>
  );
}
