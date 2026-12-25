"use client";

import type {
  PublicFormSubmitResult,
  PublicFormView as PublicFormModel,
  SubmitPublicFormInput,
} from "@/features/public-form/public-form.schema";
import type { FormErrors, FormValues } from "./public-form-state";

import { useState } from "react";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";

import { focusFirstInvalidField } from "@/components/forms/focus-first-invalid-field";
import { FormFieldError } from "@/components/forms/form-field-error";
import { useSavingLock } from "@/components/forms/use-saving-lock";
import { useRouteRefreshHold } from "@/components/modal/use-route-refresh-hold";
import { BrandLogo } from "@/components/shared/brand-logo";
import { CenteredCardPage } from "@/components/shared/centered-card-page";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { lateFocus } from "@/components/ui/late-focus";
import { captureApplicationError, runUserAction } from "@/core/errors/report-application-error";
import { cn } from "@/core/utils/cn";
import { brandStyle } from "@/features/workspace-brand/brand-color";

import { MadeWithBadge } from "./made-with-badge";
import { PublicFormFieldInput } from "./public-form-field-input";
import { canonicalFormValues, initialFormValues, missingFormValues } from "./public-form-state";

type Props = {
  form: PublicFormModel;
  token: string;
  locale: string;
  embedded: boolean;
  doneMessage?: string;
  demo?: boolean;
  onSubmit?: (input: SubmitPublicFormInput) => Promise<PublicFormSubmitResult>;
};

type Phase = { kind: "editing" } | { kind: "sent"; message: string } | { kind: "blocked" } | { kind: "demo" };

function errorTargetId(key: string): string {
  if (key === "email") return "public-form-email";
  if (key === "consent") return "public-form-consent";
  return `public-form-field-${key}`;
}

function focusAnswer(key: string) {
  const target = document.getElementById(errorTargetId(key));
  const focusable =
    target && target.matches("input, textarea, button, select, [tabindex]")
      ? target
      : target?.querySelector<HTMLElement>("input, textarea, button, select, [tabindex]");
  focusable?.focus();
  target?.scrollIntoView({ block: "center", behavior: "smooth" });
}

function leave(redirectUrl: string, embedded: boolean) {
  if (embedded) window.open(redirectUrl, "_top", "noopener");
  else window.location.assign(redirectUrl);
}

function Badge() {
  const t = useTranslations();

  return (
    <MadeWithBadge className="mx-auto" id="public-form-badge" label={t("PublicForm.badge")} spot="form" target="_top" />
  );
}

function WorkspaceMark({ name, logoUrl }: { name: string; logoUrl?: string | null }) {
  const t = useTranslations();
  const initial = Array.from(name.trim())[0]?.toUpperCase() ?? "";

  return (
    <div className="flex items-center gap-2.5" data-public-form-workspace="">
      {logoUrl ? (
        <BrandLogo name={name} src={logoUrl} />
      ) : (
        <span
          aria-hidden
          className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-sm font-semibold text-primary"
        >
          {initial}
        </span>
      )}

      <p className="min-w-0 truncate text-xs text-muted-foreground">{t("PublicForm.byline", { workspace: name })}</p>
    </div>
  );
}

function FormCard({ embedded, children }: { embedded: boolean; children: React.ReactNode }) {
  return (
    <div
      className={cn(
        "flex flex-col gap-6 rounded-2xl border border-border bg-card",
        embedded ? "p-5" : "p-5 shadow-sm sm:p-8",
      )}
      data-public-form-card=""
    >
      {children}
    </div>
  );
}

export function PublicFormView({ form, token, locale, embedded, doneMessage, demo = false, onSubmit }: Props) {
  const t = useTranslations();
  const [emptyValues] = useState<FormValues>(() => initialFormValues(form.fields));
  const [values, setValues] = useState(emptyValues);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState("");
  const [errors, setErrors] = useState<FormErrors>({});
  const [phase, setPhase] = useState<Phase>({ kind: "editing" });
  const [sending, setSending] = useState(false);
  const [fillId, setFillId] = useState(() => crypto.randomUUID());
  useRouteRefreshHold(values !== emptyValues || email !== "" || name !== "" || phase.kind !== "editing");

  const shownOnly = !onSubmit && !demo;
  const locked = sending || shownOnly;
  const savingLock = useSavingLock(sending);
  const textLock = shownOnly ? { disabled: true, readOnly: false } : savingLock;

  const submit = async (answers: HTMLFormElement) => {
    if (locked) return;
    const missing = missingFormValues(form, values, { email, consent });
    setErrors(missing);
    if (Object.keys(missing).length > 0) {
      focusAnswer(Object.keys(missing)[0]);
      return;
    }
    if (demo || !onSubmit) {
      setPhase({ kind: "demo" });
      return;
    }

    setSending(true);
    try {
      const result = await onSubmit({
        token,
        renderToken: form.renderToken,
        fillId,
        locale,
        website,
        consent,
        email: form.person ? email : undefined,
        name: form.person?.nameLabel ? name : undefined,
        answers: canonicalFormValues(form.fields, values, locale),
      });
      if (result.status === "submitted") {
        setPhase({ kind: "sent", message: result.message });
        if (result.redirectUrl) leave(result.redirectUrl, embedded);
      } else if (result.status === "invalid") {
        setErrors(result.errors);
        focusFirstInvalidField(answers);
      } else setPhase({ kind: "blocked" });
    } catch (error) {
      captureApplicationError(error);
      setPhase({ kind: "blocked" });
    } finally {
      setSending(false);
    }
  };

  const wrapper = embedded ? "min-h-full w-full bg-background p-0" : "w-full";
  const framed = (content: React.ReactNode) => (embedded ? content : <CenteredCardPage>{content}</CenteredCardPage>);
  const shown: Phase = doneMessage === undefined ? phase : { kind: "sent", message: doneMessage };
  const accent = brandStyle(form.brand?.accentColor);
  const brandAccent = accent ? form.brand?.accentColor : undefined;
  const logoUrl = form.brand?.logoUrl;

  if (shown.kind !== "editing") {
    const title =
      shown.kind === "sent"
        ? t("PublicForm.sentTitle")
        : shown.kind === "demo"
          ? t("PublicForm.demoTitle")
          : t("PublicForm.unavailableTitle");
    const body =
      shown.kind === "sent"
        ? shown.message
        : shown.kind === "demo"
          ? t("PublicForm.demoBody")
          : t("PublicForm.blockedBody");
    const again = (shown.kind === "sent" && doneMessage === undefined) || shown.kind === "demo";

    return framed(
      <div className={wrapper} data-brand-accent={brandAccent} id="public-form" style={accent}>
        <main className="mx-auto flex w-full max-w-xl flex-col gap-4">
          <FormCard embedded={embedded}>
            {form.workspaceName ? <WorkspaceMark logoUrl={logoUrl} name={form.workspaceName} /> : null}

            <div className="flex flex-col items-start gap-3" data-public-form-phase={shown.kind} role="status">
              {shown.kind === "blocked" ? (
                <TriangleAlert aria-hidden className="size-9 text-muted-foreground" />
              ) : (
                <CircleCheck aria-hidden className="size-9 text-success" />
              )}

              <h1 className="text-xl font-semibold tracking-tight" id="public-form-sent-title">
                {title}
              </h1>

              <p className="text-sm text-muted-foreground" id="public-form-sent-message">
                {body}
              </p>

              {again ? (
                <Button
                  className="mt-1"
                  id="public-form-send-another"
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setFillId(crypto.randomUUID());
                    setValues(initialFormValues(form.fields));
                    setConsent(false);
                    setErrors({});
                    setPhase({ kind: "editing" });
                  }}
                >
                  {t("PublicForm.sendAnother")}
                </Button>
              ) : null}

              {shown.kind === "blocked" ? (
                <Button
                  className="mt-1"
                  id="public-form-back"
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    const moveFocus = lateFocus();
                    setPhase({ kind: "editing" });
                    moveFocus(() => document.getElementById("public-form-submit"));
                  }}
                >
                  {t("PublicForm.backToAnswers")}
                </Button>
              ) : null}
            </div>
          </FormCard>

          {form.badge ? <Badge /> : null}
        </main>
      </div>,
    );
  }

  const errorKeys = Object.keys(errors);
  const errorLabel = (key: string) =>
    key === "email"
      ? (form.person?.emailLabel ?? key)
      : key === "consent"
        ? t("PublicForm.privacyNotice")
        : (form.fields.find((field) => field.fieldId === key)?.label ?? key);
  const hasRequired = Boolean(form.person) || form.fields.some((field) => field.required);

  return framed(
    <div className={wrapper} data-brand-accent={brandAccent} id="public-form" style={accent}>
      <main className="mx-auto flex w-full max-w-xl flex-col gap-4">
        <FormCard embedded={embedded}>
          {form.workspaceName ? <WorkspaceMark logoUrl={logoUrl} name={form.workspaceName} /> : null}

          <header className="flex flex-col gap-1.5">
            <h1 className="text-2xl font-semibold tracking-tight" id="public-form-title">
              {form.title}
            </h1>

            {form.description ? <p className="text-sm text-muted-foreground">{form.description}</p> : null}
          </header>

          <form
            noValidate
            className="flex flex-col gap-5"
            onSubmit={(event) => {
              event.preventDefault();
              const answers = event.currentTarget;
              runUserAction(() => submit(answers));
            }}
          >
            {errorKeys.length > 0 ? (
              <div
                className="flex gap-2.5 rounded-lg bg-destructive/8 p-3 text-destructive-soft-foreground"
                id="public-form-error-summary"
                role="alert"
              >
                <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />

                <div className="flex min-w-0 flex-col gap-1">
                  <p className="text-sm font-medium">
                    {t("PublicForm.errors.summaryCount", { count: errorKeys.length })}
                  </p>

                  <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                    {errorKeys.map((key) => (
                      <li key={key}>
                        <a
                          className="underline underline-offset-2"
                          data-error-link={key}
                          href={`#${errorTargetId(key)}`}
                          onClick={(event) => {
                            event.preventDefault();
                            focusAnswer(key);
                          }}
                        >
                          {errorLabel(key)}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : null}

            {hasRequired ? (
              <p className="flex items-center gap-1 text-xs text-muted-foreground" id="public-form-required-legend">
                <span aria-hidden className="text-destructive">
                  *
                </span>

                <span>{t("PublicForm.requiredLegend")}</span>
              </p>
            ) : null}

            {form.person ? (
              <>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="public-form-email">
                    {form.person.emailLabel}

                    <span aria-hidden className="text-destructive">
                      *
                    </span>
                  </Label>

                  <Input
                    {...textLock}
                    aria-required
                    aria-describedby={errors.email ? "public-form-email-error" : undefined}
                    aria-invalid={Boolean(errors.email)}
                    autoComplete="email"
                    id="public-form-email"
                    inputMode="email"
                    maxLength={320}
                    name="email"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                  />

                  {errors.email ? (
                    <FormFieldError id="public-form-email-error">
                      {errors.email === "required" ? t("PublicForm.errors.required") : t("PublicForm.errors.email")}
                    </FormFieldError>
                  ) : null}
                </div>

                {form.person.nameLabel ? (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="public-form-name">{form.person.nameLabel}</Label>

                    <Input
                      {...textLock}
                      autoComplete="name"
                      id="public-form-name"
                      maxLength={200}
                      name="name"
                      type="text"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                    />
                  </div>
                ) : null}
              </>
            ) : null}

            {form.fields.map((field) => (
              <PublicFormFieldInput
                key={field.fieldId}
                disabled={shownOnly}
                error={errors[field.fieldId]}
                field={field}
                sending={sending}
                value={values[field.fieldId]}
                onChange={(value) => setValues((current) => ({ ...current, [field.fieldId]: value }))}
              />
            ))}

            <div aria-hidden className="absolute -left-[9999px] size-0 overflow-hidden">
              <label htmlFor="public-form-website">{t("PublicForm.honeypot")}</label>

              <input
                autoComplete="off"
                id="public-form-website"
                name="website"
                tabIndex={-1}
                type="text"
                value={website}
                onChange={(event) => setWebsite(event.target.value)}
              />
            </div>

            {form.consent ? (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-start gap-2">
                  <Checkbox
                    aria-describedby={errors.consent ? "public-form-consent-error" : undefined}
                    aria-invalid={Boolean(errors.consent)}
                    checked={consent}
                    disabled={locked}
                    id="public-form-consent"
                    onCheckedChange={(checked) => setConsent(checked === true)}
                  />

                  <Label className="block leading-snug font-normal" htmlFor="public-form-consent">
                    {`${form.consent.text} `}

                    <a
                      className="whitespace-nowrap text-primary underline underline-offset-4"
                      href={form.consent.privacyUrl}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      {t("PublicForm.privacyNotice")}
                    </a>
                  </Label>
                </div>

                {errors.consent ? (
                  <FormFieldError id="public-form-consent-error">{t("PublicForm.errors.consent")}</FormFieldError>
                ) : null}
              </div>
            ) : null}

            <Button disabled={locked} id="public-form-submit" size="lg" type="submit">
              {sending ? t("PublicForm.sending") : form.submitLabel}
            </Button>
          </form>
        </FormCard>

        {form.badge ? <Badge /> : null}
      </main>
    </div>,
  );
}
