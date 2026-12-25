"use client";

import type { FormEvent } from "react";
import type {
  BookingIdentity,
  BookingVideoShown,
  PublicBookingPage,
  PublicBookingSubmitResult,
} from "@/ee/calendar/booking.schema";
import type { WorkspaceBrand } from "@/features/workspace-brand/workspace-brand.schema";
import type { BookingSlot } from "./booking-slot-pages";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowLeft, CalendarCheck, CalendarDays, Clock, Video } from "lucide-react";

import { readPublicBookingSlotsAction, submitPublicBookingAction } from "./actions";
import { BookingContactField } from "./booking-contact-field";
import { BookingIdentityHeader, useVideoLabel } from "./booking-identity";
import { BOOKING_SLOT_DAYS } from "./booking-slot-pages";
import {
  type BookingSlotReader,
  BookingSlotPicker,
  BookingSlotsSkeleton,
  useBookingSlots,
} from "./booking-slot-picker";
import { BOOKING_TOUCH_TARGET } from "./booking-touch-target";

import { AppCard } from "@/components/card/app-card";
import { focusFirstInvalidField } from "@/components/forms/focus-first-invalid-field";
import { useRouteRefreshHold } from "@/components/modal/use-route-refresh-hold";
import { MadeWithBadge } from "@/components/public-form/made-with-badge";
import { PublicFormFieldInput } from "@/components/public-form/public-form-field-input";
import {
  canonicalFormValues,
  type FormErrors,
  type FormValues,
  missingAnswers,
} from "@/components/public-form/public-form-state";
import { Alert } from "@/components/shared/alert";
import { CenteredCardPage } from "@/components/shared/centered-card-page";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { runUserAction } from "@/core/errors/report-application-error";
import { cn } from "@/core/utils/cn";
import { browserTimeZone } from "@/core/utils/time-zone";
import { timeZoneLabel } from "@/core/utils/time-zone-names";
import { brandStyle } from "@/features/workspace-brand/brand-color";

type Confirmed = Extract<PublicBookingSubmitResult, { status: "booked" }>;

export type PublicBookingPreview = { slots: BookingSlot[]; timeZone: string };

export function PublicBookingFrame({
  children,
  aside,
  preview = false,
  brand = null,
}: {
  children: React.ReactNode;
  aside?: React.ReactNode;
  preview?: boolean;
  brand?: WorkspaceBrand | null;
}) {
  const t = useTranslations();
  const accent = brandStyle(brand?.accentColor);
  const body = (
    <div
      className="@container/booking flex w-full flex-col items-center gap-4"
      data-booking-preview={preview ? "" : undefined}
      data-brand-accent={accent ? brand?.accentColor : undefined}
      id={preview ? undefined : "public-booking"}
      style={accent}
    >
      <main
        className={cn("w-full shrink-0", aside ? "max-w-md @2xl/booking:max-w-3xl @4xl/booking:max-w-5xl" : "max-w-xl")}
      >
        <AppCard
          className={cn("overflow-hidden", aside && "grid @4xl/booking:grid-cols-[17rem_minmax(0,1fr)]")}
          data-booking-card=""
        >
          {aside ? (
            <aside className="flex min-w-0 flex-col gap-3 border-b p-5 @2xl/booking:p-6 @4xl/booking:border-r @4xl/booking:border-b-0">
              {aside}
            </aside>
          ) : null}

          <div className="flex min-w-0 flex-col gap-5 p-5 @2xl/booking:p-6">{children}</div>
        </AppCard>
      </main>

      {preview ? null : <MadeWithBadge id="public-booking-badge" label={t("PublicLink.upsell.badge")} spot="booking" />}
    </div>
  );

  if (preview) return <div className="w-full bg-background p-3">{body}</div>;

  return <CenteredCardPage>{body}</CenteredCardPage>;
}

export function useBookingWhen(timeZone: string | null) {
  const locale = useLocale();

  return useCallback(
    (iso: string) =>
      new Intl.DateTimeFormat(locale, { dateStyle: "full", timeStyle: "short", timeZone: timeZone ?? "UTC" }).format(
        new Date(iso),
      ),
    [locale, timeZone],
  );
}

export function BookingSummary({
  identity,
  title,
  durationMinutes,
  showDuration = true,
  video = null,
  when,
  description,
}: {
  identity: BookingIdentity;
  title: string;
  durationMinutes: number;
  showDuration?: boolean;
  video?: BookingVideoShown;
  when?: string | null;
  description?: string | null;
}) {
  const t = useTranslations();
  const videoLabel = useVideoLabel()(video);

  return (
    <>
      <BookingIdentityHeader identity={identity} />

      <h1 className="text-xl font-semibold tracking-tight text-balance" id="public-booking-title">
        {title}
      </h1>

      {showDuration || videoLabel || when ? (
        <ul className="flex flex-col gap-2 text-sm text-muted-foreground">
          {showDuration ? (
            <li className="flex items-center gap-2" data-booking-duration="">
              <Clock aria-hidden className="size-4 shrink-0" />

              {t("PublicBooking.minutes", { minutes: durationMinutes })}
            </li>
          ) : null}

          {videoLabel ? (
            <li className="flex items-center gap-2" data-booking-video={video ?? ""}>
              <Video aria-hidden className="size-4 shrink-0" />

              {videoLabel}
            </li>
          ) : null}

          {when ? (
            <li className="flex items-start gap-2 font-medium text-foreground" data-booking-when="">
              <CalendarDays aria-hidden className="mt-0.5 size-4 shrink-0" />

              {when}
            </li>
          ) : null}
        </ul>
      ) : null}

      {description ? <p className="text-sm whitespace-pre-line">{description}</p> : null}
    </>
  );
}

function SlotForm({
  readOnly,
  onSubmit,
  children,
}: {
  readOnly: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  children: React.ReactNode;
}) {
  if (readOnly) {
    return (
      <div className="flex flex-col gap-4" data-booking-form="">
        {children}
      </div>
    );
  }

  return (
    <form noValidate className="flex flex-col gap-4" data-booking-form="" onSubmit={onSubmit}>
      {children}
    </form>
  );
}

export function PublicBookingUnavailable({ rateLimited }: { rateLimited: boolean }) {
  const t = useTranslations();

  return (
    <PublicBookingFrame>
      <Alert
        description={rateLimited ? t("PublicBooking.rateLimited") : t("PublicBooking.unavailable")}
        role="status"
        variant="warning"
      />
    </PublicBookingFrame>
  );
}

export function PublicBookingView({
  page,
  token,
  preview,
}: {
  page: PublicBookingPage;
  token: string;
  preview?: PublicBookingPreview;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const readOnly = preview !== undefined;
  const [visitorTimeZone, setTimeZone] = useState<string | null>(null);
  const timeZone = visitorTimeZone ?? preview?.timeZone ?? null;
  const read = useCallback<BookingSlotReader>(
    (from) => readPublicBookingSlotsAction({ token, days: BOOKING_SLOT_DAYS, ...(from ? { from } : {}) }),
    [token],
  );
  const { slots, loadFailed, loadingMore, complete, reload, showMonth } = useBookingSlots(
    readOnly ? null : read,
    preview?.slots,
  );
  const [slot, setSlot] = useState<BookingSlot | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [answers, setAnswers] = useState<FormValues>({});
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [problem, setProblem] = useState<"slotTaken" | "unavailable" | "rateLimited" | null>(null);
  const [confirmed, setConfirmed] = useState<Confirmed | null>(null);
  const when = useBookingWhen(timeZone);
  useRouteRefreshHold(!readOnly && (slot !== null || name !== "" || email !== "" || confirmed !== null));

  useEffect(() => {
    if (!readOnly) setTimeZone(browserTimeZone());
  }, [readOnly]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!slot || !timeZone || submitting || readOnly) return;

    const form = event.currentTarget;
    const missing = missingAnswers(page.questions, answers);
    if (!name.trim()) missing.name = "required";
    if (!email.trim()) missing.email = "required";
    setProblem(null);
    setErrors(missing);
    if (Object.keys(missing).length > 0) {
      focusFirstInvalidField(form);
      return;
    }

    setSubmitting(true);
    try {
      const result = await submitPublicBookingAction({
        token,
        startsAt: slot.startsAt,
        name,
        email,
        timeZone,
        answers: canonicalFormValues(page.questions, answers, locale),
        website,
        renderToken: page.renderToken,
      });
      if (result.status === "booked") setConfirmed(result);
      else if (result.status === "invalid") {
        setErrors(Object.fromEntries(result.fields.map((id) => [id, id === "email" ? "email" : "invalid"])));
        focusFirstInvalidField(form);
      } else {
        setProblem(result.status);
        if (result.status === "slotTaken") {
          setSlot(null);
          await reload();
        }
      }
    } catch {
      setProblem("unavailable");
    } finally {
      setSubmitting(false);
    }
  }

  if (confirmed) {
    return (
      <PublicBookingFrame brand={page.brand}>
        <div className="flex flex-col gap-5" data-booking-confirmed="">
          <BookingIdentityHeader identity={page.identity} />

          <div className="flex flex-col gap-2">
            <CalendarCheck aria-hidden className="size-8 text-success" />

            <h1 className="text-xl font-semibold tracking-tight">{t("PublicBooking.confirmedTitle")}</h1>

            <p className="text-sm text-muted-foreground">
              {confirmed.successMessage ?? t("PublicBooking.confirmedText")}
            </p>
          </div>

          <dl className="flex flex-col gap-1 rounded-lg border bg-muted/40 p-4 text-sm">
            <dt className="font-medium">{confirmed.title}</dt>

            <dd className="text-foreground">{when(confirmed.startsAt)}</dd>

            {timeZone ? <dd className="text-xs text-muted-foreground">{timeZoneLabel(timeZone)}</dd> : null}

            <dd className="text-muted-foreground">{t("PublicBooking.with", { host: confirmed.hostName })}</dd>

            {confirmed.conferenceUrl ? (
              <dd className="pt-1">
                <a
                  className="text-primary underline underline-offset-4"
                  href={confirmed.conferenceUrl}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  {t("PublicBooking.joinLink")}
                </a>
              </dd>
            ) : null}
          </dl>

          {confirmed.manageUrl ? (
            <div>
              <Button asChild className={BOOKING_TOUCH_TARGET} variant="secondary">
                <a data-booking-manage-link="" href={confirmed.manageUrl}>
                  {t("PublicBooking.manage")}
                </a>
              </Button>
            </div>
          ) : null}
        </div>
      </PublicBookingFrame>
    );
  }

  return (
    <PublicBookingFrame
      aside={
        <BookingSummary
          description={page.description}
          durationMinutes={page.durationMinutes}
          identity={page.identity}
          showDuration={page.showDuration}
          title={page.title}
          video={page.video}
          when={slot ? when(slot.startsAt) : null}
        />
      }
      brand={page.brand}
      preview={readOnly}
    >
      {loadFailed ? (
        <Alert
          action={
            <Button size="sm" variant="secondary" onClick={() => runUserAction(reload)}>
              {t("PublicBooking.retry")}
            </Button>
          }
          description={t("PublicBooking.loadFailed")}
          role="alert"
          variant="destructive"
        />
      ) : null}

      {problem ? (
        <Alert
          description={
            problem === "slotTaken"
              ? t("PublicBooking.problem.slotTaken")
              : problem === "rateLimited"
                ? t("PublicBooking.problem.rateLimited")
                : t("PublicBooking.problem.unavailable")
          }
          role="alert"
          variant="warning"
        />
      ) : null}

      {(slots === null || !timeZone) && !loadFailed ? <BookingSlotsSkeleton /> : null}

      {slots && !slots.length && !loadFailed && !loadingMore ? (
        <p className="text-sm text-muted-foreground" data-booking-no-slots="">
          {t("PublicBooking.noSlots")}
        </p>
      ) : null}

      {slots?.length && timeZone ? (
        <div className={slot ? "hidden" : undefined}>
          <BookingSlotPicker
            complete={complete}
            horizonEndsAt={page.horizonEndsAt}
            loadingMore={loadingMore}
            selected={slot}
            slots={slots}
            timeZone={timeZone}
            onMonth={showMonth}
            onSelect={setSlot}
            onTimeZone={setTimeZone}
          />
        </div>
      ) : null}

      {slot ? (
        <SlotForm readOnly={readOnly} onSubmit={(event) => runUserAction(() => submit(event))}>
          <BookingContactField
            autoComplete="name"
            disabled={readOnly}
            error={errors.name && t("PublicForm.errors.required")}
            id="booking-name"
            label={t("PublicBooking.name")}
            maxLength={200}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />

          <BookingContactField
            autoComplete="email"
            disabled={readOnly}
            error={
              errors.email &&
              (errors.email === "required" ? t("PublicForm.errors.required") : t("PublicForm.errors.email"))
            }
            id="booking-email"
            label={t("PublicBooking.email")}
            maxLength={320}
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />

          {page.questions.map((question) => (
            <PublicFormFieldInput
              key={question.fieldId}
              disabled={submitting || readOnly}
              error={errors[question.fieldId]}
              field={question}
              value={answers[question.fieldId]}
              onChange={(value) => setAnswers((current) => ({ ...current, [question.fieldId]: value }))}
            />
          ))}

          <div aria-hidden className="absolute -left-[9999px] size-px overflow-hidden">
            <label htmlFor="booking-website">{t("PublicBooking.honeypot")}</label>

            <input
              autoComplete="off"
              id="booking-website"
              name="website"
              tabIndex={-1}
              type="text"
              value={website}
              onChange={(event) => setWebsite(event.target.value)}
            />
          </div>

          <div className="flex flex-col-reverse gap-2 @md/booking:flex-row @md/booking:items-center @md/booking:justify-end">
            <Button
              className={BOOKING_TOUCH_TARGET}
              data-booking-back=""
              disabled={submitting}
              variant="ghost"
              onClick={() => setSlot(null)}
            >
              <ArrowLeft aria-hidden className="size-4" />

              {t("Common.actions.back")}
            </Button>

            <Button className={BOOKING_TOUCH_TARGET} disabled={submitting || readOnly} type="submit">
              {submitting ? <Spinner aria-label={t("Loading.text")} className="size-4" /> : null}

              {t("PublicBooking.confirm")}
            </Button>
          </div>
        </SlotForm>
      ) : null}
    </PublicBookingFrame>
  );
}
