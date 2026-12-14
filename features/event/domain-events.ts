import type { AccountRemovalReason } from "@/ee/messaging/connect/account-removal-reason";
import type { RoutineDto } from "@/ee/routines/routine.schema";
import type { LegalAcceptanceAuditPayload, LegalNoticeAuditPayload } from "@/features/legal/legal-audit.schema";
import type { AutomationRuleFiredPayload } from "@/features/automation-rules/automation-rule-fired";
import type {
  BookingChangedPayload,
  FormSubmittedPayload,
  WebhookReceivedPayload,
} from "@/features/event/external-trigger-events";
import type { RoleDto } from "@/features/role/role.schema";
import type { WebhookEventPayload } from "@/features/webhook/webhook-event-payload";
import type { WikiPageDto } from "@/features/wiki/wiki.schema";

import type { MessagingProvider, Status } from "@/generated/prisma";

export enum DomainEvent {
  USER_REGISTERED = "user.registered",
  USER_UPDATED = "user.updated",
  ROLE_CREATED = "role.created",
  ROLE_UPDATED = "role.updated",
  ROLE_DELETED = "role.deleted",
  WEBHOOK_CREATED = "webhook.created",
  WEBHOOK_UPDATED = "webhook.updated",
  WEBHOOK_DELETED = "webhook.deleted",
  WIKI_PAGE_CREATED = "wiki_page.created",
  WIKI_PAGE_UPDATED = "wiki_page.updated",
  WIKI_PAGE_DELETED = "wiki_page.deleted",
  WIKI_PAGE_RESTORED = "wiki_page.restored",
  WIKI_PAGE_DELETED_PERMANENTLY = "wiki_page.deletedPermanently",
  ROUTINE_CREATED = "routine.created",
  ROUTINE_UPDATED = "routine.updated",
  ROUTINE_DELETED = "routine.deleted",
  ROUTINE_RESTORED = "routine.restored",
  ROUTINE_DELETED_PERMANENTLY = "routine.deletedPermanently",
  CONNECTED_ACCOUNT_CREATED = "connected_account.created",
  CONNECTED_ACCOUNT_DELETED = "connected_account.deleted",
  CONNECTED_ACCOUNT_UPDATED = "connected_account.updated",
  CONNECTED_ACCOUNT_RECONNECTED = "connected_account.reconnected",
  CONNECTED_ACCOUNT_RESYNCED = "connected_account.resynced",
  MESSAGING_MESSAGE_RECEIVED = "messaging.message.received",
  MESSAGING_MESSAGE_UPDATED = "messaging.message.updated",
  MESSAGING_MESSAGE_DELETED = "messaging.message.deleted",
  MESSAGING_MESSAGE_REACTION = "messaging.message.reaction",
  MESSAGING_EMAIL_RECEIVED = "messaging.email.received",
  MESSAGING_EMAIL_DELETED = "messaging.email.deleted",
  MESSAGING_CHAT_UPDATED = "messaging.chat.updated",
  MESSAGING_CHAT_DELETED = "messaging.chat.deleted",
  MESSAGING_CALENDAR_CHANGED = "messaging.calendar.changed",
  MESSAGING_CALENDAR_EVENT_CHANGED = "messaging.calendar_event.changed",
  MESSAGING_RELATION_CREATED = "messaging.relation.created",
  LEGAL_NOTICE_SENT = "legal.notice_sent",
  LEGAL_DOCUMENTS_ACCEPTED = "legal.documents_accepted",
  RECORDS_EXPORTED = "records.exported",
  PUBLIC_LINK_CREATED = "public_link.created",
  PUBLIC_LINK_REVOKED = "public_link.revoked",
  PUBLIC_LINKS_ALLOWED = "public_link.allowed",
  PUBLIC_LINKS_BLOCKED = "public_link.blocked",
  FORM_SUBMITTED = "form.submitted",
  WEBHOOK_RECEIVED = "webhook.received",
  BOOKING_CHANGED = "booking.changed",
  AUTOMATION_RULE_FIRED = "automation.rule.fired",
}

type ConnectedAccountAuditPayload = {
  provider: MessagingProvider;
  displayName: string | null;
  emailAddress: string | null;
};

type EventOf<P, Actor = string> = { userId: Actor; companyId: string; entityId: string; payload: P };

type Changes = Record<string, { previous: unknown; current: unknown }>;

type MessagingMessagePayload = {
  connectedAccountId: string;
  provider: MessagingProvider;
  providerMessageId: string;
  threadId: string;
};

type MessagingChatPayload = {
  connectedAccountId: string;
  provider: MessagingProvider;
  providerThreadId: string;
  threadId: string;
};

export type DomainEventMap = {
  [DomainEvent.USER_REGISTERED]: EventOf<{
    email: string;
    firstName: string;
    lastName: string;
    status: Status;
    avatarUrl: string | null;
    roleId: string | null;
    isNewCompany: boolean;
  }>;
  [DomainEvent.USER_UPDATED]: EventOf<{ changes: Changes }>;
  [DomainEvent.ROLE_CREATED]: EventOf<RoleDto>;
  [DomainEvent.ROLE_UPDATED]: EventOf<{ role: RoleDto; changes: Changes }>;
  [DomainEvent.ROLE_DELETED]: EventOf<RoleDto>;
  [DomainEvent.WEBHOOK_CREATED]: EventOf<WebhookEventPayload>;
  [DomainEvent.WEBHOOK_UPDATED]: EventOf<{ webhook: WebhookEventPayload; changes: Changes }>;
  [DomainEvent.WEBHOOK_DELETED]: EventOf<WebhookEventPayload>;
  [DomainEvent.WIKI_PAGE_CREATED]: EventOf<WikiPageDto>;
  [DomainEvent.WIKI_PAGE_UPDATED]: EventOf<{ wikiPage: WikiPageDto; changes: Changes }>;
  [DomainEvent.WIKI_PAGE_DELETED]: EventOf<WikiPageDto>;
  [DomainEvent.WIKI_PAGE_RESTORED]: EventOf<{ id: string; title: string }, string | null>;
  [DomainEvent.WIKI_PAGE_DELETED_PERMANENTLY]: EventOf<{ id: string; title: string }, string | null>;
  [DomainEvent.ROUTINE_RESTORED]: EventOf<{ id: string; name: string }, string | null>;
  [DomainEvent.ROUTINE_DELETED_PERMANENTLY]: EventOf<{ id: string; name: string }, string | null>;
  [DomainEvent.ROUTINE_CREATED]: EventOf<RoutineDto>;
  [DomainEvent.ROUTINE_UPDATED]: EventOf<{ routine: RoutineDto; changes: Changes }>;
  [DomainEvent.ROUTINE_DELETED]: EventOf<RoutineDto>;
  [DomainEvent.CONNECTED_ACCOUNT_CREATED]: EventOf<ConnectedAccountAuditPayload>;
  [DomainEvent.CONNECTED_ACCOUNT_DELETED]: EventOf<
    ConnectedAccountAuditPayload & { removalReason?: AccountRemovalReason }
  >;
  [DomainEvent.CONNECTED_ACCOUNT_UPDATED]: EventOf<{
    connectedAccount: ConnectedAccountAuditPayload;
    changes: Changes;
  }>;
  [DomainEvent.CONNECTED_ACCOUNT_RECONNECTED]: EventOf<ConnectedAccountAuditPayload>;
  [DomainEvent.CONNECTED_ACCOUNT_RESYNCED]: EventOf<ConnectedAccountAuditPayload>;
  [DomainEvent.MESSAGING_MESSAGE_RECEIVED]: EventOf<MessagingMessagePayload, null>;
  [DomainEvent.MESSAGING_MESSAGE_UPDATED]: EventOf<MessagingMessagePayload, null>;
  [DomainEvent.MESSAGING_MESSAGE_DELETED]: EventOf<MessagingMessagePayload, null>;
  [DomainEvent.MESSAGING_MESSAGE_REACTION]: EventOf<MessagingMessagePayload, null>;
  [DomainEvent.MESSAGING_EMAIL_RECEIVED]: EventOf<MessagingMessagePayload, null>;
  [DomainEvent.MESSAGING_EMAIL_DELETED]: EventOf<MessagingMessagePayload, null>;
  [DomainEvent.MESSAGING_CHAT_UPDATED]: EventOf<MessagingChatPayload, null>;
  [DomainEvent.MESSAGING_CHAT_DELETED]: EventOf<MessagingChatPayload, null>;
  [DomainEvent.MESSAGING_CALENDAR_CHANGED]: EventOf<{ connectedAccountId: string; providerCalendarId: string }, null>;
  [DomainEvent.MESSAGING_CALENDAR_EVENT_CHANGED]: EventOf<
    { connectedAccountId: string; providerCalendarId: string; providerEventId: string },
    null
  >;
  [DomainEvent.MESSAGING_RELATION_CREATED]: EventOf<
    { connectedAccountId: string; provider: MessagingProvider; providerUserId: string },
    null
  >;
  [DomainEvent.LEGAL_NOTICE_SENT]: EventOf<LegalNoticeAuditPayload>;
  [DomainEvent.LEGAL_DOCUMENTS_ACCEPTED]: EventOf<LegalAcceptanceAuditPayload>;
  [DomainEvent.RECORDS_EXPORTED]: EventOf<{
    typeId: string;
    rowCount: number;
    truncated: boolean;
    scope: "selection" | "view";
  }>;
  [DomainEvent.PUBLIC_LINK_CREATED]: EventOf<{ name: string; viewId: string; expiresAt: string | null }>;
  [DomainEvent.PUBLIC_LINK_REVOKED]: EventOf<{ name: string; viewId: string }>;
  [DomainEvent.PUBLIC_LINKS_ALLOWED]: EventOf<{ activeLinkCount: number }>;
  [DomainEvent.PUBLIC_LINKS_BLOCKED]: EventOf<{ activeLinkCount: number }>;
  [DomainEvent.FORM_SUBMITTED]: EventOf<FormSubmittedPayload, null>;
  [DomainEvent.WEBHOOK_RECEIVED]: EventOf<WebhookReceivedPayload, null>;
  [DomainEvent.BOOKING_CHANGED]: EventOf<BookingChangedPayload, null>;
  [DomainEvent.AUTOMATION_RULE_FIRED]: EventOf<AutomationRuleFiredPayload>;
};
