"use client";

import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { PublicFormEditor } from "@/features/public-form/public-form.schema";
import type { FormDraft } from "./public-form-draft";
import type { PublicFormSettingKey, PublicFormTabStore } from "./public-form-tab.store";

import { ChevronRight, MessageSquare, ShieldCheck, Type, User, Zap } from "lucide-react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { LabeledSelect } from "@/components/forms/labeled-select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/core/utils/cn";
import { APP_LOCALES } from "@/i18n/locale-registry";

import { PublicFormAfterSubmitChain, useAfterSubmitSteps } from "./public-form-after-submit-chain";

const AUTO_LOCALE = "auto";

type Change = (patch: Partial<FormDraft>) => void;

function TextSetting({
  id,
  label,
  value,
  max,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  max: number;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>

      <Input id={id} maxLength={max} value={value} onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}

function SwitchSetting({
  id,
  label,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <Switch checked={checked} id={id} onCheckedChange={onChange} />

      <Label htmlFor={id}>{label}</Label>
    </div>
  );
}

type LanguageItem = { value: string; label: string };

function useLanguageItems(): LanguageItem[] {
  const t = useTranslations();
  return [
    { value: AUTO_LOCALE, label: t("PublicForm.builder.languageAuto") },
    ...APP_LOCALES.map((locale) => ({ value: locale, label: t(`Common.locales.${locale}`) })),
  ];
}

function PageSettings({
  draft,
  languages,
  onChange,
}: {
  draft: FormDraft;
  languages: LanguageItem[];
  onChange: Change;
}) {
  const t = useTranslations();

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <TextSetting
          id="public-form-title-input"
          label={t("PublicForm.builder.pageTitle")}
          max={120}
          value={draft.title}
          onChange={(value) => onChange({ title: value })}
        />
      </div>

      <div className="flex flex-col gap-1.5 sm:col-span-2">
        <Label htmlFor="public-form-description-input">{t("PublicForm.builder.pageDescription")}</Label>

        <Textarea
          id="public-form-description-input"
          maxLength={600}
          rows={2}
          value={draft.description}
          onChange={(event) => onChange({ description: event.target.value })}
        />
      </div>

      <TextSetting
        id="public-form-submit-label"
        label={t("PublicForm.builder.submitLabel")}
        max={60}
        value={draft.submitLabel}
        onChange={(value) => onChange({ submitLabel: value })}
      />

      <LabeledSelect
        id="public-form-language"
        items={languages}
        label={t("PublicForm.builder.language")}
        value={draft.locale || AUTO_LOCALE}
        onValueChange={(value) => onChange({ locale: value === AUTO_LOCALE ? "" : value })}
      />
    </div>
  );
}

function PersonSettings({ draft, editor, onChange }: { draft: FormDraft; editor: PublicFormEditor; onChange: Change }) {
  const t = useTranslations();
  const lists = editor.peopleLists;
  const current = lists.find((list) => list.typeId === draft.personTypeId) ?? lists[0];

  const pickList = (typeId: string) => {
    const next = lists.find((list) => list.typeId === typeId);
    onChange({
      personTypeId: typeId,
      personRelationshipId: next?.relationships[0]?.id ?? "",
      personNameFieldId: next?.nameFields.find((field) => field.primary)?.fieldId ?? next?.nameFields[0]?.fieldId ?? "",
    });
  };

  if (lists.length === 0) {
    return (
      <p className="text-xs text-muted-foreground" id="public-form-person-unavailable">
        {t("PublicForm.builder.personUnavailable")}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <SwitchSetting
        checked={draft.personEnabled}
        id="public-form-person-enabled"
        label={t("PublicForm.builder.personEnabled")}
        onChange={(checked) => onChange({ personEnabled: checked })}
      />

      {draft.personEnabled && current ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextSetting
            id="public-form-person-email-label"
            label={t("PublicForm.builder.emailLabel")}
            max={120}
            value={draft.emailLabel}
            onChange={(value) => onChange({ emailLabel: value })}
          />

          <TextSetting
            id="public-form-person-name-label"
            label={t("PublicForm.builder.nameLabel")}
            max={120}
            value={draft.nameLabel}
            onChange={(value) => onChange({ nameLabel: value })}
          />

          <LabeledSelect
            id="public-form-person-list"
            items={lists.map((list) => ({ value: list.typeId, label: list.label }))}
            label={t("PublicForm.builder.personList")}
            value={current.typeId}
            onValueChange={pickList}
          />

          <LabeledSelect
            id="public-form-person-relationship"
            items={current.relationships.map((relation) => ({
              value: relation.id,
              label: `${relation.sourceLabel} / ${relation.targetLabel}`,
            }))}
            label={t("PublicForm.builder.personRelationship")}
            value={draft.personRelationshipId}
            onValueChange={(value) => onChange({ personRelationshipId: value })}
          />

          {current.nameFields.length > 0 ? (
            <LabeledSelect
              id="public-form-person-name-field"
              items={current.nameFields.map((field) => ({ value: field.fieldId, label: field.label }))}
              label={t("PublicForm.builder.personNameField")}
              value={draft.personNameFieldId}
              onValueChange={(value) => onChange({ personNameFieldId: value })}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function ConsentSettings({
  draft,
  onChange,
  onConsentChange,
}: {
  draft: FormDraft;
  onChange: Change;
  onConsentChange: (enabled: boolean) => void;
}) {
  const t = useTranslations();

  return (
    <div className="flex flex-col gap-3">
      <SwitchSetting
        checked={draft.consentEnabled}
        id="public-form-consent-enabled"
        label={t("PublicForm.builder.consentEnabled")}
        onChange={onConsentChange}
      />

      {draft.consentEnabled ? (
        <>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="public-form-consent-text">{t("PublicForm.builder.consentText")}</Label>

            <Textarea
              id="public-form-consent-text"
              maxLength={600}
              rows={2}
              value={draft.consentText}
              onChange={(event) => onChange({ consentText: event.target.value })}
            />
          </div>

          <TextSetting
            id="public-form-privacy-url"
            label={t("PublicForm.builder.privacyUrl")}
            max={2000}
            value={draft.privacyUrl}
            onChange={(value) => onChange({ privacyUrl: value })}
          />

          <p className="text-xs text-muted-foreground">{t("PublicForm.builder.consentEvidence")}</p>
        </>
      ) : null}
    </div>
  );
}

function SuccessSettings({ draft, onChange }: { draft: FormDraft; onChange: Change }) {
  const t = useTranslations();

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="public-form-success-message">{t("PublicForm.builder.successMessage")}</Label>

        <Textarea
          id="public-form-success-message"
          maxLength={500}
          rows={2}
          value={draft.successMessage}
          onChange={(event) => onChange({ successMessage: event.target.value })}
        />
      </div>

      <TextSetting
        id="public-form-redirect-url"
        label={t("PublicForm.builder.redirectUrl")}
        max={2000}
        value={draft.redirectUrl}
        onChange={(value) => onChange({ redirectUrl: value })}
      />
    </div>
  );
}

const SettingRow = observer(function SettingRow({
  store,
  setting,
  icon: Icon,
  title,
  summary,
  children,
}: {
  store: PublicFormTabStore;
  setting: PublicFormSettingKey;
  icon: LucideIcon;
  title: string;
  summary: string;
  children: ReactNode;
}) {
  const open = store.openSetting === setting;
  const id = `public-form-setting-${setting}`;

  return (
    <li className={cn(open && "bg-accent")} id={`public-form-section-${setting}`}>
      <button
        aria-controls={`${id}-body`}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-3 py-2.5 text-start hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
        id={id}
        type="button"
        onClick={() => store.toggleSetting(setting)}
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
          <Icon aria-hidden className="size-4" />
        </span>

        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-sm font-medium">{title}</span>

          <span className="truncate text-xs text-muted-foreground" data-setting-summary="">
            {summary}
          </span>
        </span>

        <ChevronRight
          aria-hidden
          className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")}
        />
      </button>

      {open ? (
        <div className="px-3 pt-1 pb-4 sm:ps-14" id={`${id}-body`}>
          {children}
        </div>
      ) : null}
    </li>
  );
});

export const PublicFormSettings = observer(function PublicFormSettings({ store }: { store: PublicFormTabStore }) {
  const t = useTranslations();
  const { draft, editor, chain } = store;
  const steps = useAfterSubmitSteps(
    chain ?? { createsRecord: true, personListLabel: null, recipients: null, rules: [] },
    editor?.typeLabel ?? "",
  );
  const languages = useLanguageItems();
  if (!draft || !editor) return null;
  const language = languages.find((item) => item.value === (draft.locale || AUTO_LOCALE))?.label ?? "";

  const person = editor.peopleLists.find((list) => list.typeId === draft.personTypeId) ?? editor.peopleLists[0];
  const onChange = store.patch;
  const rulesSummary =
    chain && chain.rules.length > 0
      ? t("PublicForm.builder.automationCount", { count: chain.rules.length })
      : t("PublicForm.builder.noAutomations");

  return (
    <section aria-labelledby="public-form-settings-title" className="flex flex-col gap-2.5" id="public-form-settings">
      <h3 className="text-sm font-semibold" id="public-form-settings-title">
        {t("PublicForm.builder.sectionSettings")}
      </h3>

      <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
        <SettingRow
          icon={Type}
          setting="page"
          store={store}
          summary={[draft.title, draft.submitLabel, language].filter(Boolean).join(" · ")}
          title={t("PublicForm.builder.sectionPage")}
        >
          <PageSettings draft={draft} languages={languages} onChange={onChange} />
        </SettingRow>

        <SettingRow
          icon={User}
          setting="person"
          store={store}
          summary={
            draft.personEnabled && person
              ? t("PublicForm.builder.personSummary", { list: person.label })
              : t("PublicForm.builder.personOff")
          }
          title={t("PublicForm.builder.sectionPerson")}
        >
          <PersonSettings draft={draft} editor={editor} onChange={onChange} />
        </SettingRow>

        <SettingRow
          icon={ShieldCheck}
          setting="consent"
          store={store}
          summary={draft.consentEnabled ? t("PublicForm.builder.consentOn") : t("PublicForm.builder.consentOff")}
          title={t("PublicForm.builder.sectionConsent")}
        >
          <ConsentSettings
            draft={draft}
            onChange={onChange}
            onConsentChange={(enabled) =>
              enabled ? store.addConsentLine(t("PublicForm.builder.consentDefault")) : store.removeConsentLine()
            }
          />
        </SettingRow>

        <SettingRow
          icon={MessageSquare}
          setting="success"
          store={store}
          summary={draft.redirectUrl.trim() ? draft.redirectUrl : draft.successMessage}
          title={t("PublicForm.builder.sectionSuccess")}
        >
          <SuccessSettings draft={draft} onChange={onChange} />
        </SettingRow>

        {chain ? (
          <SettingRow
            icon={Zap}
            setting="next"
            store={store}
            summary={`${steps.join(" → ")} · ${rulesSummary}`}
            title={t("PublicForm.afterSubmit.title")}
          >
            <PublicFormAfterSubmitChain
              chain={chain}
              formId={editor.form?.id ?? null}
              listLabel={editor.typeLabel}
              typeId={store.typeId}
            />
          </SettingRow>
        ) : null}
      </ul>
    </section>
  );
});
