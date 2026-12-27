"use client";

import type { ChangeEvent } from "react";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";

import { BrandLogo } from "@/components/shared/brand-logo";
import { Button } from "@/components/ui/button";
import { runUserAction } from "@/core/errors/report-application-error";
import { BRAND_LOGO_TYPES, type BrandLogoRefusal, brandLogoRefusal } from "@/features/workspace-brand/brand-image";

import { fieldDescribedBy, fieldErrorId, fieldHintId } from "./field-ids";
import { FormFieldError } from "./form-field-error";
import { FormLabel } from "./form-label";

const BASE64_CHUNK_BYTES = 0x8000;

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += BASE64_CHUNK_BYTES)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + BASE64_CHUNK_BYTES));
  return btoa(binary);
}

type Props = {
  idPrefix: string;
  label: string;
  emptyLabel: string;
  uploadLabel: string;
  name: string;
  src: string | null;
  disabled?: boolean;
  onPick: (base64: string, file: File) => void;
  onRemove: () => void;
};

export function BrandImageField({
  idPrefix,
  label,
  emptyLabel,
  uploadLabel,
  name,
  src,
  disabled,
  onPick,
  onRemove,
}: Props) {
  const t = useTranslations();
  const fileInput = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<BrandLogoRefusal | null>(null);

  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    runUserAction(async () => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const refusal = brandLogoRefusal(bytes);
      setProblem(refusal);
      if (!refusal) onPick(toBase64(bytes), file);
    });
  };

  return (
    <div className="flex flex-col gap-1.5" data-brand-image-field="">
      <FormLabel htmlFor={`${idPrefix}-input`} invalid={problem !== null}>
        {label}
      </FormLabel>

      <div className="flex flex-wrap items-center gap-3">
        <div
          className="flex h-12 min-w-12 items-center justify-center rounded-md border border-dashed border-border px-2"
          id={`${idPrefix}-preview`}
        >
          {src ? <BrandLogo name={name} src={src} /> : <span className="text-xs text-subdued">{emptyLabel}</span>}
        </div>

        <input
          ref={fileInput}
          accept={BRAND_LOGO_TYPES.join(",")}
          aria-describedby={fieldDescribedBy(idPrefix, problem, true)}
          className="sr-only"
          disabled={disabled}
          id={`${idPrefix}-input`}
          tabIndex={-1}
          type="file"
          onChange={choose}
        />

        <Button
          aria-describedby={fieldDescribedBy(idPrefix, problem, true)}
          disabled={disabled}
          id={`${idPrefix}-upload`}
          size="sm"
          type="button"
          variant="secondary"
          onClick={() => fileInput.current?.click()}
        >
          {uploadLabel}
        </Button>

        {src ? (
          <Button
            disabled={disabled}
            id={`${idPrefix}-remove`}
            size="sm"
            type="button"
            variant="ghost"
            onClick={() => {
              setProblem(null);
              onRemove();
            }}
          >
            {t("Common.actions.remove")}
          </Button>
        ) : null}
      </div>

      <span className="text-xs text-subdued" id={fieldHintId(idPrefix)}>
        {t("Workspaces.branding.logoHint")}
      </span>

      {problem ? (
        <FormFieldError id={fieldErrorId(idPrefix)}>
          {problem === "tooLarge" ? t("Workspaces.branding.logoTooLarge") : t("Workspaces.branding.logoUnsupported")}
        </FormFieldError>
      ) : null}
    </div>
  );
}
