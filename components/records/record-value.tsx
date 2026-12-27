"use client";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useTranslations } from "next-intl";
import { observer } from "mobx-react-lite";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";

import type { CalculatedValue, RecordFieldView, RecordMember } from "@/features/records/record-model.schema";
import type { RecordIdentity } from "@/features/records/record-identity.schema";
import type { PreviewFile } from "./use-record-file-preview";

import { AppChip } from "@/components/chip/app-chip";
import { MemberChip } from "@/components/chip/member-chip";
import { AppChipStack } from "@/components/chip/app-chip-stack";
import { ContactValue } from "@/components/records/contact-value";
import { ChannelIconStack } from "@/components/shared/channel-icon-stack";
import { EmptyValue } from "@/components/shared/empty-value";
import { toChipColor } from "@/constants/chip-colors";
import { cn } from "@/core/utils/cn";
import { currencyFractionDigits } from "@/features/records/derived-value-format";
import { AddressValue } from "@/components/records/address-value";

import { RecordFileChips } from "./record-file-chips";

import { formattedTextExcerpt } from "@/features/records/record-presentation";

type DecimalFormat = { currency?: string | null; compact?: boolean; maximumFractionDigits?: number };

export function useRecordValueFormat() {
  const intl = useHydratedIntlStore();
  const locale = intl.formattingLocale;
  return {
    locale,
    decimal: (
      value: string | number,
      { currency = null, compact = false, maximumFractionDigits }: DecimalFormat = {},
    ) =>
      new Intl.NumberFormat(locale, {
        style: currency ? "currency" : "decimal",
        ...(currency ? { currency } : {}),
        notation: compact ? "compact" : "standard",
        maximumFractionDigits: maximumFractionDigits ?? (compact ? 2 : 20),
      }).format(value as unknown as number),
    number: (value: number) => intl.formatNumber(value),
    percent: (ratio: number) =>
      new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(ratio),
    date: (value: Date, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, options).format(value),
    isoDate: (value: string, dateOnly: boolean) =>
      dateOnly
        ? intl.formatDescriptiveShortDate(new Date(value), { timeZone: "UTC" })
        : intl.formatDescriptiveShortDateTime(new Date(value)),
  };
}

export const RecordValue = observer(function RecordValue({
  result,
  field,
  members = [],
  files = [],
  identities,
  wrap = false,
  overflowMenu = true,
  compact = false,
  inChip = false,
}: {
  result?: CalculatedValue;
  field: Pick<RecordFieldView, "valueType" | "format" | "multiple"> & {
    label?: string;
    options: ReadonlyArray<Pick<RecordFieldView["options"][number], "id" | "label" | "color">>;
  };
  members?: RecordMember[];
  files?: PreviewFile[];
  identities?: Array<Pick<RecordIdentity, "id" | "provider" | "value" | "displayName" | "profileUrl">>;
  wrap?: boolean;
  overflowMenu?: boolean;
  compact?: boolean;
  inChip?: boolean;
}) {
  const valueFormat = useRecordValueFormat();
  const t = useTranslations();
  if (field.valueType === "channels") {
    return identities?.length ? (
      <ChannelIconStack action={field.format?.onClick ?? "open"} identifiers={identities} />
    ) : (
      <EmptyValue />
    );
  }
  if (!result || result.state === "missing") return <EmptyValue />;
  if (result.state === "restricted")
    return <span className="text-muted-foreground">{t("RecordModel.restricted")}</span>;
  if (result.state === "error") return <span className="text-destructive">{t("RecordModel.calculationError")}</span>;
  const value = result.value;
  if (value.kind === "select") {
    const option = field.options.find((option) => option.id === value.value);
    return (
      <AppChip variant={toChipColor(option?.color)}>{option?.label ?? t("RecordModel.unavailableOption")}</AppChip>
    );
  }
  if (value.kind === "selectList") {
    return (
      <AppChipStack
        fill={!compact}
        items={value.value.map((id) => {
          const option = field.options.find((option) => option.id === id);
          return {
            id,
            label: option?.label ?? t("RecordModel.unavailableOption"),
            variant: toChipColor(option?.color),
          };
        })}
        overflowMenu={overflowMenu}
      />
    );
  }
  if (value.kind === "file") {
    return (
      <RecordFileChips
        compact={compact}
        fileIds={value.value}
        files={files}
        group={field.label}
        members={members}
        overflowMenu={overflowMenu}
      />
    );
  }
  if (value.kind === "address") {
    return (
      <AddressValue
        action={field.format?.onClick ?? "open"}
        address={value.value}
        inChip={inChip}
        locale={valueFormat.locale}
        wrap={wrap}
      />
    );
  }
  if (value.kind === "boolean") return <span>{value.value ? t("RecordModel.yes") : t("RecordModel.no")}</span>;
  if ((value.kind === "text" || value.kind === "textList") && field.valueType === "url") {
    const values = value.kind === "text" ? [value.value] : value.value;
    return (
      <span className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-x-2">
        {values.map((entry, index) => (
          <ContactValue
            key={`${entry}-${index}`}
            action={field.format?.onClick ?? "open"}
            inChip={inChip}
            kind="url"
            value={entry}
            wrap={wrap}
          />
        ))}
      </span>
    );
  }
  if (value.kind === "textList") return <span>{value.value.join(", ")}</span>;
  if (value.kind === "decimal") {
    return (
      <span className="font-mono tabular-nums">
        {valueFormat.decimal(
          value.value,
          compact && value.currency
            ? {
                currency: value.currency,
                compact: true,
                maximumFractionDigits: Math.min(1, field.format?.decimalPlaces ?? 1),
              }
            : {
                currency: value.currency,
                maximumFractionDigits:
                  field.format?.decimalPlaces ?? (value.currency ? currencyFractionDigits(value.currency) : 10),
              },
        )}
      </span>
    );
  }
  if (value.kind === "date" || value.kind === "dateTime")
    return <time dateTime={value.value}>{valueFormat.isoDate(value.value, value.kind === "date")}</time>;

  if (value.kind === "range") {
    return (
      <span>
        {[value.start, value.end]
          .filter(Boolean)
          .map((value) => valueFormat.isoDate(value ?? "", field.valueType === "dateRange"))
          .filter(Boolean)
          .join(" – ")}
      </span>
    );
  }
  if (value.kind === "richText") {
    const excerpt = formattedTextExcerpt(value.documentJson);
    if (!excerpt) return <EmptyValue />;
    return (
      <span
        className={cn(
          "text-muted-foreground",
          wrap ? "line-clamp-2 whitespace-normal break-words" : "block max-w-80 truncate",
        )}
      >
        {excerpt}
      </span>
    );
  }
  if (value.kind === "member") {
    const member = members.find((user) => user.id === value.value);
    return member ? <MemberChip member={member} /> : <AppChip>{t("RecordModel.member")}</AppChip>;
  }
  if (wrap) return <span className="whitespace-pre-wrap break-words">{value.value}</span>;
  const text = String(value.value);
  const [firstLine, ...more] = text.split(/\r?\n/);
  const hasMore = more.some((line) => line.trim());
  if (!hasMore) return <span className="truncate">{text}</span>;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="truncate" data-multiline-value="">
          {`${firstLine.trimEnd()} …`}
        </span>
      </TooltipTrigger>

      <TooltipContent className="max-w-sm whitespace-pre-wrap break-words" data-multiline-value-full="">
        {text}
      </TooltipContent>
    </Tooltip>
  );
});
