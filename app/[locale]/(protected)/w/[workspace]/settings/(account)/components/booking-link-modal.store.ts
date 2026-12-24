import type { FormEvent } from "react";
import type { RootStore } from "@/core/stores/root.store";
import type {
  BookingAssignmentKind,
  BookingConflictCalendar,
  BookingImageShownKind,
  BookingLinkDto,
  BookingNameShownKind,
  BookingQuestion,
} from "@/ee/calendar/booking.schema";
import type { BookingSetup } from "@/ee/calendar/booking-setup";
import type { WorkingHours, WorkingWeekday } from "@/ee/calendar/working-hours";

import { action, computed, makeObservable, observable, override } from "mobx";

import { Resource } from "@/generated/prisma";

import { saveBookingLinkAction } from "../../../calendar/booking-actions";

import { BaseModalStore } from "@/core/base/base-modal.store";
import { browserTimeZone } from "@/core/utils/time-zone";
import { DEFAULT_BOOKING_APPEARANCE } from "@/ee/calendar/booking-appearance";
import { DEFAULT_WORKING_HOURS } from "@/ee/calendar/working-hours";
import { isCalendarDate } from "@/features/record-calendar/calendar-date";

export type BookingLinkForm = {
  id: string;
  title: string;
  description: string;
  calendarId: string;
  durationMinutes: number;
  bufferMinutes: number;
  minNoticeMinutes: number;
  horizonDays: number;
  timeZone: string;
  workingHours: WorkingHours;
  withVideo: boolean;
  personTypeId: string;
  personRelationshipId: string;
  recordTypeId: string;
  startFieldId: string;
  questions: BookingQuestion[];
  successMessage: string;
  enabled: boolean;
  assignment: BookingAssignmentKind;
  hostUserIds: string[];
  inviteeChanges: boolean;
  nameShown: BookingNameShownKind;
  customName: string;
  imageShown: BookingImageShownKind;
  imagePreviewUrl: string;
  imageUpload: string;
  showDuration: boolean;
  showVideo: boolean;
  accentColor: string;
  bookableFrom: string;
  bookableUntil: string;
  blockedDates: string[];
  excludedCalendarIds: string[];
};

export const REMOVE_IMAGE = "remove";

export type BookingHostOption = { userId: string; name: string };

export type BookingCalendarChoice = Omit<BookingConflictCalendar, "checked">;

const EMPTY_SETUP: BookingSetup = { calendars: [], lists: [], relationships: [], blockedReason: null };

const APPEARANCE_DEFAULTS = {
  nameShown: DEFAULT_BOOKING_APPEARANCE.nameShown,
  customName: DEFAULT_BOOKING_APPEARANCE.customName ?? "",
  imageShown: DEFAULT_BOOKING_APPEARANCE.imageShown,
  imagePreviewUrl: "",
  imageUpload: "",
  showDuration: true,
  showVideo: true,
  accentColor: DEFAULT_BOOKING_APPEARANCE.accentColor ?? "",
} satisfies Partial<BookingLinkForm>;

function availabilityDefaults(): Pick<
  BookingLinkForm,
  "bookableFrom" | "bookableUntil" | "blockedDates" | "excludedCalendarIds"
> {
  return { bookableFrom: "", bookableUntil: "", blockedDates: [], excludedCalendarIds: [] };
}

function emptyForm(setup: BookingSetup): BookingLinkForm {
  return {
    id: "",
    title: "",
    description: "",
    calendarId: setup.calendars[0]?.id ?? "",
    durationMinutes: 30,
    bufferMinutes: 0,
    minNoticeMinutes: 240,
    horizonDays: 30,
    timeZone: browserTimeZone(),
    workingHours: structuredClone(DEFAULT_WORKING_HOURS),
    withVideo: false,
    personTypeId: "",
    personRelationshipId: "",
    recordTypeId: "",
    startFieldId: "",
    questions: [],
    successMessage: "",
    enabled: true,
    assignment: "single",
    hostUserIds: [],
    inviteeChanges: true,
    ...APPEARANCE_DEFAULTS,
    ...availabilityDefaults(),
  };
}

function pageOwnerId(link: BookingLinkDto): string | null {
  const further = new Set(link.hosts.map((host) => host.userId));

  return link.conflictCalendars.find((calendar) => !further.has(calendar.hostUserId))?.hostUserId ?? null;
}

function linkForm(link: BookingLinkDto): BookingLinkForm {
  return {
    id: link.id,
    title: link.title,
    description: link.description ?? "",
    calendarId: link.calendarId ?? "",
    durationMinutes: link.durationMinutes,
    bufferMinutes: link.bufferMinutes,
    minNoticeMinutes: link.minNoticeMinutes,
    horizonDays: link.horizonDays,
    timeZone: link.timeZone,
    workingHours: structuredClone(link.workingHours),
    withVideo: link.withVideo,
    personTypeId: link.personTypeId ?? "",
    personRelationshipId: link.personRelationshipId ?? "",
    recordTypeId: link.recordTypeId ?? "",
    startFieldId: link.startFieldId ?? "",
    questions: structuredClone(link.questions),
    successMessage: link.successMessage ?? "",
    enabled: link.enabled,
    assignment: link.assignment,
    hostUserIds: link.hosts.map((host) => host.userId),
    inviteeChanges: link.inviteeChanges,
    nameShown: link.nameShown,
    customName: link.customName ?? "",
    imageShown: link.imageShown,
    imagePreviewUrl: link.imageUrl ?? "",
    imageUpload: "",
    showDuration: link.showDuration,
    showVideo: link.showVideo,
    accentColor: link.accentColor ?? "",
    bookableFrom: link.bookableFrom ?? "",
    bookableUntil: link.bookableUntil ?? "",
    blockedDates: [...link.blockedDates],
    excludedCalendarIds: [...link.excludedCalendarIds],
  };
}

export class BookingLinkModalStore extends BaseModalStore<BookingLinkForm> {
  setup: BookingSetup = EMPTY_SETUP;
  onSaved: (() => void) | null = null;
  calendarMissing = false;
  hostOptions: BookingHostOption[] = [];
  calendarChoices: BookingCalendarChoice[] = [];
  viewOnly = false;
  private storedHosts: BookingHostOption[] = [];
  private ownerId: string | null = null;
  private storedCalendars: BookingCalendarChoice[] = [];

  constructor(rootStore: RootStore) {
    super(rootStore, emptyForm(EMPTY_SETUP), Resource.inboxMessages);

    makeObservable<BookingLinkModalStore, "storedCalendars" | "ownerId">(this, {
      setup: observable.ref,
      hostOptions: observable.ref,
      calendarChoices: observable.ref,
      storedCalendars: observable.ref,
      ownerId: observable,
      calendarMissing: observable,
      viewOnly: observable,
      isReadOnly: override,
      conflictCalendarGroups: computed,
      configure: action,
      start: action,
      toggleConflictCalendar: action,
      addBlockedDate: action,
      removeBlockedDate: action,
      setDay: action,
      setHours: action,
      setImage: action,
      removeImage: action,
    });
  }

  configure = (
    setup: BookingSetup,
    onSaved: () => void,
    hostOptions: BookingHostOption[] = [],
    viewOnly = false,
    calendarChoices: BookingCalendarChoice[] = [],
  ) => {
    this.setup = setup;
    this.onSaved = onSaved;
    this.hostOptions = hostOptions;
    this.viewOnly = viewOnly;
    this.calendarChoices = calendarChoices;
  };

  override get isReadOnly(): boolean {
    return this.viewOnly || super.isReadOnly;
  }

  get knownHosts(): BookingHostOption[] {
    const known = new Map(this.hostOptions.map((host) => [host.userId, host]));
    for (const host of this.storedHosts) if (!known.has(host.userId)) known.set(host.userId, host);

    return [...known.values()];
  }

  private get hostsChanged(): boolean {
    const wanted = this.form.assignment === "roundRobin" ? this.form.hostUserIds : [];
    const stored = this.storedHosts.map((host) => host.userId);

    return wanted.length !== stored.length || wanted.some((userId) => !stored.includes(userId));
  }

  toggleHost = (userId: string, hosting: boolean) => {
    const without = this.form.hostUserIds.filter((id) => id !== userId);
    this.onChange("hostUserIds", hosting ? [...without, userId] : without);
  };

  get selectedRecordList() {
    return this.setup.lists.find((list) => list.id === this.form.recordTypeId) ?? null;
  }

  get personRelationships() {
    const { personTypeId, recordTypeId } = this.form;
    return this.setup.relationships.filter(
      (relation) =>
        (relation.sourceTypeId === recordTypeId && relation.targetTypeId === personTypeId) ||
        (relation.targetTypeId === recordTypeId && relation.sourceTypeId === personTypeId),
    );
  }

  get unusedQuestionFields() {
    const used = new Set(this.form.questions.map((question) => question.fieldId));
    return (this.selectedRecordList?.questionFields ?? []).filter((field) => !used.has(field.id));
  }

  start = (link?: BookingLinkDto, invoker?: HTMLElement | null) => {
    this.calendarMissing = link ? link.calendarId === null : false;
    this.storedHosts = link ? link.hosts.map(({ userId, name }) => ({ userId, name })) : [];
    this.storedCalendars = link ? link.conflictCalendars.map(({ checked: _checked, ...calendar }) => calendar) : [];
    this.ownerId = (link ? pageOwnerId(link) : null) ?? this.rootStore.userStore.user?.id ?? null;
    this.onInitOrRefresh(link ? linkForm(link) : emptyForm(this.setup));
    if (invoker) this.openFrom(invoker);
    else this.open();
  };

  get conflictCalendarGroups(): Array<{ hostUserId: string; hostName: string; calendars: BookingCalendarChoice[] }> {
    const owner = this.ownerId ?? this.rootStore.userStore.user?.id ?? "";
    const hostIds = [owner, ...(this.form.assignment === "roundRobin" ? this.form.hostUserIds : [])];
    const known = new Map<string, BookingCalendarChoice>();
    for (const calendar of [...this.storedCalendars, ...this.calendarChoices]) known.set(calendar.id, calendar);
    const groups = hostIds.map((hostUserId) => {
      const calendars = [...known.values()].filter((calendar) => calendar.hostUserId === hostUserId);
      return { hostUserId, hostName: calendars[0]?.hostName ?? "", calendars };
    });

    return groups.filter((group) => group.calendars.length > 0);
  }

  toggleConflictCalendar = (calendarId: string, checked: boolean) => {
    const without = this.form.excludedCalendarIds.filter((id) => id !== calendarId);
    this.onChange("excludedCalendarIds", checked ? without : [...without, calendarId]);
  };

  addBlockedDate = (date: string) => {
    if (!isCalendarDate(date) || this.form.blockedDates.includes(date)) return;
    this.onChange("blockedDates", [...this.form.blockedDates, date].sort());
  };

  removeBlockedDate = (date: string) => {
    this.onChange(
      "blockedDates",
      this.form.blockedDates.filter((item) => item !== date),
    );
  };

  setImage = (base64: string, previewUrl: string) => {
    this.onChange("imageUpload", base64);
    this.onChange("imagePreviewUrl", previewUrl);
    this.onChange("imageShown", "uploaded");
  };

  removeImage = () => {
    this.onChange("imageUpload", REMOVE_IMAGE);
    this.onChange("imagePreviewUrl", "");
    if (this.form.imageShown === "uploaded") this.onChange("imageShown", "workspaceLogo");
  };

  private chooseRelationship = () => {
    this.onChange("personRelationshipId", this.personRelationships.length === 1 ? this.personRelationships[0].id : "");
  };

  setPersonList = (typeId: string) => {
    this.onChange("personTypeId", typeId);
    this.chooseRelationship();
  };

  setRecordList = (typeId: string) => {
    this.onChange("recordTypeId", typeId);
    this.onChange("startFieldId", "");
    this.onChange("questions", []);
    this.chooseRelationship();
  };

  private changeDay = (day: WorkingWeekday, hours: WorkingHours[WorkingWeekday]) => {
    delete this.error?.properties?.workingHours?.properties?.[day];
    this.onChange(`workingHours.${day}`, hours);
  };

  setDay = (day: WorkingWeekday, open: boolean) => {
    this.changeDay(day, open ? [{ start: "09:00", end: "17:00" }] : []);
  };

  setHours = (day: WorkingWeekday, index: number, patch: { start?: string; end?: string }) => {
    this.changeDay(
      day,
      this.form.workingHours[day].map((hours, position) => (position === index ? { ...hours, ...patch } : hours)),
    );
  };

  addQuestion = (fieldId: string) => {
    this.onChange("questions", [...this.form.questions, { fieldId, required: false }]);
  };

  setQuestion = (index: number, patch: Partial<BookingQuestion>) => {
    this.onChange(
      "questions",
      this.form.questions.map((question, position) => (position === index ? { ...question, ...patch } : question)),
    );
  };

  removeQuestion = (index: number) => {
    this.onChange(
      "questions",
      this.form.questions.filter((_, position) => position !== index),
    );
  };

  protected override prepareToClose(): boolean {
    return !this.isLoading;
  }

  onSubmit = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    if (this.isLoading || this.viewOnly) return;

    this.setIsLoading(true);
    let saved = false;
    try {
      const { form } = this;
      const result = await saveBookingLinkAction({
        ...(form.id ? { id: form.id } : {}),
        calendarId: form.calendarId,
        title: form.title,
        description: form.description.trim() || null,
        durationMinutes: form.durationMinutes,
        bufferMinutes: form.bufferMinutes,
        minNoticeMinutes: form.minNoticeMinutes,
        horizonDays: form.horizonDays,
        timeZone: form.timeZone,
        workingHours: form.workingHours,
        withVideo: form.withVideo,
        personTypeId: form.personTypeId || null,
        personRelationshipId: form.personTypeId && form.recordTypeId ? form.personRelationshipId || null : null,
        recordTypeId: form.recordTypeId || null,
        startFieldId: form.recordTypeId ? form.startFieldId || null : null,
        questions: form.recordTypeId ? form.questions : [],
        successMessage: form.successMessage.trim() || null,
        enabled: form.enabled,
        assignment: form.assignment,
        inviteeChanges: form.inviteeChanges,
        ...(this.hostsChanged ? { hostUserIds: form.assignment === "roundRobin" ? form.hostUserIds : [] } : {}),
        nameShown: form.nameShown,
        customName: form.customName.trim() || null,
        imageShown: form.imageShown,
        ...(form.imageUpload ? { image: form.imageUpload === REMOVE_IMAGE ? null : form.imageUpload } : {}),
        showDuration: form.showDuration,
        showVideo: form.showVideo,
        accentColor: form.accentColor.trim().toLowerCase() || null,
        bookableFrom: form.bookableFrom || null,
        bookableUntil: form.bookableUntil || null,
        blockedDates: form.blockedDates,
        excludedCalendarIds: form.excludedCalendarIds,
      });
      if (!result.ok) {
        this.setError(result.error);
        return;
      }

      saved = true;
      this.setIsLoading(false);
      this.toastSuccess("Booking.saved");
      this.close();
      this.onSaved?.();
    } finally {
      if (!saved) this.setIsLoading(false);
    }
  };
}
