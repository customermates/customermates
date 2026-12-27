import type { MessagingProvider, MessagingThreadType, RecordIdentityProvider } from "@/generated/prisma";
import type { MessagingAttendee } from "./messaging.schema";

import { parseChannelHandle } from "@/features/records/channel-value";
import { getProviderProfileUrl } from "./provider";
import { isEmailProvider, isHandleProvider, isPhoneProvider } from "@/features/records/record-identity-provider";

function isGroupThread(thread: { type: MessagingThreadType }): boolean {
  return thread.type !== "single";
}

function groupThreadName(
  thread: {
    name: string | null;
    subject: string | null;
    participants: { length: number };
  },
  t: (key: string, values?: Record<string, string | number>) => string,
): string {
  return thread.name?.trim() || thread.subject?.trim() || t("Inbox.groupThread", { count: thread.participants.length });
}

type LinkableAttendee = Pick<MessagingAttendee, "isSelf" | "identifier" | "records">;

export function isAttendeeUnlinked(attendee: LinkableAttendee): boolean {
  return !attendee.isSelf && Boolean(attendee.identifier?.trim()) && !attendee.records?.length;
}

function threadHasUnlinkedAttendee(attendees: LinkableAttendee[]): boolean {
  return attendees.some(isAttendeeUnlinked);
}

const UNIPILE_UNSUPPORTED_REGEX = /Unipile cannot display this type of message/i;

export function isUnipileUnsupportedBody(text: string | null | undefined): boolean {
  return Boolean(text && UNIPILE_UNSUPPORTED_REGEX.test(text));
}

const PHONE_JID_REGEX = /^(\d{6,15})@(?:s\.whatsapp\.net|c\.us)$/i;
const PHONE_REGEX = /^\+?\d[\d\s\-()]*$/;

export function formatChannelIdentifier(
  provider: RecordIdentityProvider,
  identifier: string | null | undefined,
): string {
  const id = identifier?.trim() ?? "";

  if (!id) return "";

  const phoneJid = PHONE_JID_REGEX.exec(id);
  if (phoneJid) return `+${phoneJid[1]}`;

  if (isPhoneProvider(provider) && PHONE_REGEX.test(id)) return `+${id.replace(/\D/g, "")}`;

  if (isPhoneProvider(provider) && id.includes("@")) return "";

  return id;
}

function channelUrl(provider: RecordIdentityProvider, value: string, profileUrl?: string | null): string | null {
  return profileUrl ?? getProviderProfileUrl(provider, value);
}

export function channelDisplayLabel(
  provider: RecordIdentityProvider,
  value: string,
  profileUrl?: string | null,
): string {
  const url = channelUrl(provider, value, profileUrl);
  if (!url) return formatChannelIdentifier(provider, value);

  try {
    const parsed = new URL(url);
    return `${parsed.hostname.replace(/^www\./, "")}${parsed.pathname.replace(/\/$/, "")}`;
  } catch {
    return url;
  }
}

export function messageSenderName(message: {
  provider: MessagingProvider;
  sender: {
    displayName?: string | null;
    identifier: string | null | undefined;
    records?: Array<{ title: string }>;
  };
}): string | null {
  return (
    message.sender.displayName?.trim() ||
    (message.sender.records?.length === 1 ? message.sender.records[0]?.title : null) ||
    identifierLabel(message.provider, message.sender.identifier) ||
    null
  );
}

export function displayableIdentifier(
  provider: RecordIdentityProvider,
  identifier: string | null | undefined,
): string | null {
  const id = identifier?.trim();

  if (!id) return null;

  const profileUrl = getProviderProfileUrl(provider, id);

  if (profileUrl) return profileUrl;
  if (isEmailProvider(provider)) return id;

  if (isPhoneProvider(provider)) {
    const formatted = formatChannelIdentifier(provider, id);

    return formatted.startsWith("+") ? formatted : null;
  }

  return null;
}

export function identifierLabel(
  provider: RecordIdentityProvider,
  identifier: string | null | undefined,
): string | null {
  const id = identifier?.trim();

  if (!id) return null;
  if (isHandleProvider(provider)) return parseChannelHandle(provider, id) || id;

  return displayableIdentifier(provider, id);
}

function isPhoneLikeLabel(label: string, identifier: string | null | undefined): boolean {
  const labelDigits = label.replace(/\D/g, "");

  return labelDigits.length > 0 && labelDigits === (identifier ?? "").replace(/\D/g, "");
}

export function participantLabel(
  participant: MessagingAttendee,
  provider: MessagingProvider,
  fallback: string,
): string {
  const displayName = participant.displayName?.trim();
  if (displayName && !isPhoneLikeLabel(displayName, participant.identifier)) return displayName;

  const recordName = participant.records?.length === 1 ? participant.records[0]?.title : null;
  return recordName || identifierLabel(provider, participant.identifier) || displayName || fallback;
}

export function threadCounterpart<T extends { isSelf?: boolean | null }>(participants: T[]): T | null {
  return participants.find((p) => !p.isSelf) ?? participants[0] ?? null;
}

export function deriveThreadDisplay(
  thread: {
    type: MessagingThreadType;
    name: string | null;
    subject: string | null;
    provider: MessagingProvider;
    participants: MessagingAttendee[];
    isOwner: boolean;
  },
  t: (key: string, values?: Record<string, string | number>) => string,
): {
  isGroup: boolean;
  isSelfChat: boolean;
  counterpart: MessagingAttendee | null;
  displayName: string;
  displayNameSecondary: string | null;
  recipientName: string;
  avatarUrl: string | undefined;
  isUnlinked: boolean;
} {
  const isGroup = isGroupThread(thread);
  const counterpart = threadCounterpart(thread.participants);
  const isSelfChat = !isGroup && thread.participants.length > 0 && thread.participants.every((p) => p.isSelf);
  const fallback = isSelfChat
    ? thread.isOwner
      ? t("Inbox.senderYou")
      : t("Inbox.senderUnknown")
    : thread.provider === "linkedin"
      ? t("Inbox.linkedinContact")
      : t("Inbox.senderUnknown");
  const counterpartLabel = counterpart
    ? participantLabel(counterpart, thread.provider, fallback)
    : formatChannelIdentifier(thread.provider, thread.name) || fallback;
  const emailSubject = !isGroup && isEmailProvider(thread.provider) ? thread.subject?.trim() || null : null;
  const displayName = isGroup ? groupThreadName(thread, t) : (emailSubject ?? counterpartLabel);
  const counterpartDisplayName = counterpart?.displayName?.trim();
  const hasName = Boolean(
    (counterpart?.records?.length === 1 && counterpart.records[0]?.title) ||
      (counterpartDisplayName && !isPhoneLikeLabel(counterpartDisplayName, counterpart?.identifier)),
  );
  const displayNameSecondary = emailSubject
    ? counterpart
      ? counterpartLabel
      : null
    : isGroup || !counterpart
      ? null
      : hasName
        ? displayableIdentifier(thread.provider, counterpart.identifier)
        : counterpart.occupation?.trim() || counterpart.headline?.trim() || null;
  const recipientName = (!isGroup && isEmailProvider(thread.provider) && displayNameSecondary) || displayName;
  const avatarUrl = isGroup || !counterpart ? undefined : (participantAvatar(counterpart) ?? undefined);
  const isUnlinked = !isSelfChat && threadHasUnlinkedAttendee(thread.participants);

  return {
    isGroup,
    isSelfChat,
    counterpart,
    displayName,
    displayNameSecondary,
    recipientName,
    avatarUrl,
    isUnlinked,
  };
}

export function deriveMessageSender(
  message: {
    sender: MessagingAttendee;
    provider: MessagingProvider;
    direction: string;
  },
  accountOwner: { displayName: string | null; avatarUrl: string | null } | null,
  senderAvatarUrl: string | null | undefined,
  isMine: boolean,
  t: (key: string, values?: Record<string, string | number>) => string,
): {
  resolvedName: string;
  avatarName: string;
  avatarUrl: string | undefined;
  isUnlinked: boolean;
  isOutbound: boolean;
} {
  const isOutbound = message.direction === "outbound";
  const senderLabel = messageSenderName(message);
  const accountName = senderLabel || accountOwner?.displayName?.trim() || t("Inbox.senderUnknown");
  const resolvedName = isOutbound
    ? isMine
      ? t("Inbox.senderYou")
      : accountName
    : senderLabel || t("Inbox.senderUnknown");
  const avatarName = isOutbound ? accountName : senderLabel || t("Inbox.senderUnknown");
  const avatarUrl = senderAvatarUrl ?? participantAvatar(message.sender);
  const isUnlinked = !isOutbound && isAttendeeUnlinked(message.sender);

  return {
    resolvedName,
    avatarName,
    avatarUrl: avatarUrl ?? undefined,
    isUnlinked,
    isOutbound,
  };
}

export function participantAvatar(
  participant: Pick<MessagingAttendee, "pictureUrl" | "records">,
): string | null | undefined {
  return participant.pictureUrl || (participant.records?.length === 1 ? participant.records[0]?.avatarUrl : null);
}

export function channelContact(
  provider: RecordIdentityProvider,
  value: string,
  profileUrl?: string | null,
): { kind: "email" | "phone" | "url"; value: string; label: string } {
  const label = channelDisplayLabel(provider, value, profileUrl);
  if (isEmailProvider(provider)) return { kind: "email", value, label: label || value };
  if (isPhoneProvider(provider)) {
    return {
      kind: "phone",
      value: formatChannelIdentifier(provider, value) || value,
      label,
    };
  }
  return {
    kind: "url",
    value: channelUrl(provider, value, profileUrl) ?? value,
    label: label || value,
  };
}
