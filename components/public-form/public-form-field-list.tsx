"use client";

import type { LucideIcon } from "lucide-react";
import type { FormFieldOption } from "@/features/public-form/public-form.schema";
import type { DraftField } from "./public-form-draft";
import type { PublicFormTabStore } from "./public-form-tab.store";

import {
  ArrowDown,
  ArrowUp,
  AtSign,
  Calendar,
  ChevronDown,
  CircleCheck,
  Hash,
  Link2,
  ListChecks,
  Plus,
  Text,
  Type,
  User,
  Wallet,
} from "lucide-react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FOCUS_EDGE_CLASS } from "@/components/ui/focus-line";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/core/utils/cn";

const TYPE_ICONS: Record<FormFieldOption["valueType"], LucideIcon> = {
  text: Type,
  richText: Text,
  number: Hash,
  currency: Wallet,
  boolean: CircleCheck,
  date: Calendar,
  select: ListChecks,
  url: Link2,
  channels: AtSign,
};

const ROW_CLASS = cn("flex min-h-12 w-full items-center gap-3 px-3 py-2 text-start hover:bg-accent", FOCUS_EDGE_CLASS);

function PersonRow({ store }: { store: PublicFormTabStore }) {
  const t = useTranslations();
  const { draft, editor } = store;
  if (!draft?.personEnabled || !editor) return null;
  const list = editor.peopleLists.find((entry) => entry.typeId === draft.personTypeId) ?? editor.peopleLists[0];

  return (
    <li id="public-form-person-question">
      <button className={ROW_CLASS} type="button" onClick={() => store.toggleSetting("person")}>
        <User aria-hidden className="size-4 shrink-0 text-muted-foreground" />

        <span className="min-w-0 flex-1 truncate text-sm font-medium">{draft.emailLabel}</span>

        {list ? (
          <Badge className="hidden sm:inline-flex" variant="secondary">
            {list.label}
          </Badge>
        ) : null}

        <Badge variant="secondary">{t("PublicForm.builder.required")}</Badge>
      </button>
    </li>
  );
}

const QuestionRow = observer(function QuestionRow({
  store,
  field,
  option,
  position,
  count,
}: {
  store: PublicFormTabStore;
  field: DraftField;
  option: FormFieldOption | undefined;
  position: number;
  count: number;
}) {
  const t = useTranslations();
  const open = store.openField === field.fieldId;
  const lockedRequired = option?.required === true;
  const mustInclude = option?.mustInclude === true;
  const required = field.required || lockedRequired;
  const Icon = option ? TYPE_ICONS[option.valueType] : Type;
  const id = `public-form-builder-field-${field.fieldId}`;

  const update = (patch: Partial<DraftField>) => {
    const fields = store.draft?.fields.map((entry) =>
      entry.fieldId === field.fieldId ? { ...entry, ...patch } : entry,
    );
    if (fields) store.patch({ fields });
  };

  return (
    <li className={cn(open && "bg-accent")} data-question={field.fieldId} id={id}>
      <button
        aria-controls={`${id}-editor`}
        aria-expanded={open}
        className={ROW_CLASS}
        id={`${id}-toggle`}
        type="button"
        onClick={() => store.toggleField(field.fieldId)}
      >
        <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />

        <span className="min-w-0 flex-1 truncate text-sm font-medium">{field.label || option?.label}</span>

        {required ? (
          <Badge variant="secondary">
            {lockedRequired ? t("PublicForm.builder.requiredByList") : t("PublicForm.builder.required")}
          </Badge>
        ) : (
          <Badge className="hidden sm:inline-flex" variant="outline">
            {t("PublicForm.builder.optional")}
          </Badge>
        )}

        <ChevronDown
          aria-hidden
          className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")}
        />
      </button>

      {open ? (
        <div className="flex flex-col gap-3 px-3 pb-3 sm:ps-10" id={`${id}-editor`}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-label`}>{t("PublicForm.builder.questionLabel")}</Label>

              <Input
                id={`${id}-label`}
                maxLength={120}
                value={field.label}
                onChange={(event) => update({ label: event.target.value })}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-help`}>{t("PublicForm.builder.helpText")}</Label>

              <Input
                id={`${id}-help`}
                maxLength={300}
                value={field.helpText}
                onChange={(event) => update({ helpText: event.target.value })}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="flex items-center gap-2">
              <Switch
                checked={required}
                disabled={lockedRequired}
                id={`${id}-required`}
                onCheckedChange={(checked) => update({ required: checked })}
              />

              <Label className="font-normal" htmlFor={`${id}-required`}>
                {lockedRequired ? t("PublicForm.builder.requiredByList") : t("PublicForm.builder.required")}
              </Label>
            </div>

            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
              {t("PublicForm.builder.savedTo", { field: option?.label ?? field.label })}
            </span>

            <div className="flex items-center gap-3">
              <IconButton
                disabled={position === 0}
                icon={ArrowUp}
                label={t("PublicForm.builder.moveUp")}
                onClick={() => store.moveQuestion(field.fieldId, -1)}
              />

              <IconButton
                disabled={position === count - 1}
                icon={ArrowDown}
                label={t("PublicForm.builder.moveDown")}
                onClick={() => store.moveQuestion(field.fieldId, 1)}
              />

              {mustInclude ? null : (
                <Button
                  id={`${id}-remove`}
                  size="sm"
                  type="button"
                  variant="ghost"
                  onClick={() => store.removeField(field.fieldId)}
                >
                  {t("Common.actions.remove")}
                </Button>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </li>
  );
});

export const PublicFormFieldList = observer(function PublicFormFieldList({ store }: { store: PublicFormTabStore }) {
  const t = useTranslations();
  const { editor, includedFields, availableFields } = store;
  if (!editor) return null;
  const byId = new Map(editor.fields.map((option) => [option.fieldId, option]));
  const total = editor.fields.length;

  return (
    <section
      aria-labelledby="public-form-questions-title"
      className="flex flex-col gap-2.5"
      id="public-form-section-fields"
    >
      <div className="flex items-center gap-2">
        <h3 className="flex-1 text-sm font-semibold" id="public-form-questions-title">
          {t("PublicForm.builder.sectionFields")}
        </h3>

        <span className="text-xs text-muted-foreground" id="public-form-question-count">
          {t("PublicForm.builder.questionCount", { count: includedFields.length, total })}
        </span>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              disabled={availableFields.length === 0}
              id="public-form-add-question"
              size="sm"
              type="button"
              variant="secondary"
            >
              <Plus aria-hidden className="size-4" />

              {t("PublicForm.builder.addQuestion")}
            </Button>
          </DropdownMenuTrigger>

          <DropdownMenuContent
            align="end"
            aria-labelledby="public-form-add-question"
            className="max-h-80 overflow-y-auto"
          >
            {availableFields.map((field) => {
              const option = byId.get(field.fieldId);
              const Icon = option ? TYPE_ICONS[option.valueType] : Type;
              return (
                <DropdownMenuItem
                  key={field.fieldId}
                  data-add-question={field.fieldId}
                  onSelect={() => store.includeField(field.fieldId)}
                >
                  <Icon aria-hidden className="size-4" />

                  {option?.label ?? field.label}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <ul
        className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card"
        id="public-form-fields"
      >
        <PersonRow store={store} />

        {includedFields.map((field, index) => (
          <QuestionRow
            key={field.fieldId}
            count={includedFields.length}
            field={field}
            option={byId.get(field.fieldId)}
            position={index}
            store={store}
          />
        ))}

        {includedFields.length === 0 && !store.draft?.personEnabled ? (
          <li className="px-3 py-4 text-sm text-muted-foreground" id="public-form-no-questions">
            {t("PublicForm.builder.noQuestions")}
          </li>
        ) : null}
      </ul>
    </section>
  );
});
