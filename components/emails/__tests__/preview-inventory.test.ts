import type { ElementType, ReactElement } from "react";
import type { EmailLayoutSharedProps } from "../base/email-layout";
import type { AppLocale } from "@/i18n/locale-registry";

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { extname, join, relative, sep } from "node:path";

import { render } from "@react-email/render";
import { createTranslator } from "next-intl";
import { createElement } from "react";
import { describe, expect, it } from "vitest";

import AccountAccessRevoked from "../account-access-revoked";
import AccountsRemovedNotice from "../accounts-removed-notice";
import BillingWebhookAlert from "../billing-webhook-alert";
import BookingEmail from "../booking-email";
import CompanyInvite from "../company-invite";
import ContactInquiry from "../contact-inquiry";
import Feedback from "../feedback";
import LegalDocumentNoticeContract from "../legal-document-notice-contract";
import LegalDocumentNoticeInformation from "../legal-document-notice-information";
import MagicLinkEmail from "../magic-link";
import NewUserNotification from "../new-user-notification";
import NotificationEmail from "../notification-email";
import PlanPauseNotice from "../plan-pause-notice";
import ResetPassword from "../reset-password";
import SubscriptionInactivationNotice from "../subscription-inactivation-notice";
import TrialExpiredOffer from "../trial-expired-offer";
import TrialWelcome from "../trial-welcome";
import VerifyEmail from "../verify-email";
import WorkspaceRemovalNotice from "../workspace-removal-notice";
import { EmailLayout } from "../base/email-layout";
import { EMAIL_PREVIEW_LOGO_URL } from "../preview-layout-props";

import deMessages from "@/i18n/locales/de.json";
import enMessages from "@/i18n/locales/en.json";
import esMessages from "@/i18n/locales/es.json";
import frMessages from "@/i18n/locales/fr.json";
import itMessages from "@/i18n/locales/it.json";
import nlMessages from "@/i18n/locales/nl.json";
import plMessages from "@/i18n/locales/pl.json";
import ptMessages from "@/i18n/locales/pt.json";
import { APP_LOCALES, DEFAULT_LOCALE, formattingTagFor } from "@/i18n/locale-registry";
import { LEGAL_DOCUMENT_VERSIONS, type LegalDocument } from "@/constants/legal-documents";
import { walkFiles } from "@/tests/conventions/walk";

const ROOT = process.cwd();
const PREVIEW_BASE_URL = "https://preview.example.test";
const PREVIEW_FIRST_NAME = "Sofia";
const LINE_BY_STYLE_ALONE = /<(?:a|b|em|span|strong)\b[^>]*\bdisplay:\s*block/u;

type PreviewTemplate = ElementType & {
  PreviewProps?: Record<string, unknown>;
};

type PreviewDefinition = {
  audience: "operator-english" | "recipient-localized";
  expectedText: (locale: AppLocale) => string;
  key: string;
  render: (locale: AppLocale) => ReactElement;
  sendSite: string;
  sourcePath: string;
  template: PreviewTemplate;
  templatePath: string;
};

const CATALOGS = {
  de: deMessages,
  en: enMessages,
  es: esMessages,
  fr: frMessages,
  it: itMessages,
  nl: nlMessages,
  pl: plMessages,
  pt: ptMessages,
} as const;

function catalog(locale: AppLocale): typeof enMessages {
  return CATALOGS[locale] as unknown as typeof enMessages;
}

function previewLayoutProps(locale: AppLocale): EmailLayoutSharedProps {
  return {
    layoutCopy: {
      country:
        new Intl.DisplayNames([formattingTagFor(locale)], {
          type: "region",
        }).of("DE") ?? "DE",
      tagline: catalog(locale).EmailLayout.tagline,
    },
    locale,
    logoUrl: EMAIL_PREVIEW_LOGO_URL,
  };
}

function withFirstName(value: string): string {
  return value.replace("{firstName}", PREVIEW_FIRST_NAME);
}

function withInviter(value: string): string {
  return value.replace("{inviterName}", "Anna Müller");
}

function withWorkspace(value: string): string {
  return value.replace("{workspace}", "Hoffmann Consulting");
}

function localizedDate(locale: AppLocale, isoDate: string): string {
  return new Intl.DateTimeFormat(formattingTagFor(locale), {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(isoDate));
}

function legalDocuments(locale: AppLocale, documents: readonly LegalDocument[]) {
  const copy = catalog(locale).LegalDocumentNotice;

  return documents.map((document) => ({
    name: copy.documents[document],
    version: localizedDate(locale, LEGAL_DOCUMENT_VERSIONS[document]),
    liveUrl: `${PREVIEW_BASE_URL}/${document}`,
  }));
}

function localizedInactivation(
  template: PreviewTemplate,
  locale: AppLocale,
  copy: typeof enMessages.SubscriptionInactivationNotice,
): ReactElement {
  return createElement(template, {
    ...previewLayoutProps(locale),
    greeting: withFirstName(copy.greeting),
    body: copy.body,
    cta: copy.cta,
    dismiss: copy.dismiss,
    scheduleFallback: copy.scheduleFallback,
    signoff: copy.signoff,
    subject: copy.subject,
    title: copy.title,
    href: `${PREVIEW_BASE_URL}/contact`,
  });
}

const EMAIL_PREVIEW_CASES = [
  {
    key: "verify-email",
    sendSite: "verify-email",
    audience: "recipient-localized",
    sourcePath: "features/auth/auth.service.ts",
    templatePath: "components/emails/verify-email.tsx",
    template: VerifyEmail,
    expectedText: (locale) => catalog(locale).VerifyEmail.title,
    render: (locale) => {
      const copy = catalog(locale).VerifyEmail;
      return createElement(VerifyEmail, {
        ...previewLayoutProps(locale),
        ...copy,
        code: "482913",
        subject: copy.subject.replace("{code}", "482913"),
        expiry: copy.expiry.replace("{minutes}", "15"),
      });
    },
  },
  {
    key: "magic-link",
    sendSite: "magic-link",
    audience: "recipient-localized",
    sourcePath: "features/auth/auth.service.ts",
    templatePath: "components/emails/magic-link.tsx",
    template: MagicLinkEmail,
    expectedText: (locale) => catalog(locale).MagicLinkEmail.subject,
    render: (locale) => {
      const copy = catalog(locale).MagicLinkEmail;
      return createElement(MagicLinkEmail, {
        ...previewLayoutProps(locale),
        url: `${PREVIEW_BASE_URL}/api/auth/magic-link/verify?token=synthetic-preview-token`,
        ...copy,
      });
    },
  },
  {
    key: "account-access-revoked",
    sendSite: "account-access-revoked",
    audience: "recipient-localized",
    sourcePath: "features/auth/auth.service.ts",
    templatePath: "components/emails/account-access-revoked.tsx",
    template: AccountAccessRevoked,
    expectedText: (locale) => catalog(locale).AccountAccessRevoked.title,
    render: (locale) => {
      const copy = catalog(locale).AccountAccessRevoked;
      return createElement(AccountAccessRevoked, {
        ...previewLayoutProps(locale),
        href: `${PREVIEW_BASE_URL}/auth/forgot-password`,
        ...copy,
      });
    },
  },
  {
    key: "reset-password",
    sendSite: "reset-password",
    audience: "recipient-localized",
    sourcePath: "features/auth/auth.service.ts",
    templatePath: "components/emails/reset-password.tsx",
    template: ResetPassword,
    expectedText: (locale) => catalog(locale).ResetPassword.subject,
    render: (locale) => {
      const copy = catalog(locale).ResetPassword;
      return createElement(ResetPassword, {
        ...previewLayoutProps(locale),
        url: `${PREVIEW_BASE_URL}/auth/reset-password?token=synthetic-preview-token`,
        ...copy,
      });
    },
  },
  {
    key: "new-user-notification",
    sendSite: "new-user-notification",
    audience: "operator-english",
    sourcePath: "features/auth/auth.service.ts",
    templatePath: "components/emails/new-user-notification.tsx",
    template: NewUserNotification,
    expectedText: () => "New user registration",
    render: (locale) =>
      createElement(NewUserNotification, {
        ...previewLayoutProps(locale),
        provider: "Google",
        usersHref: `${PREVIEW_BASE_URL}/operator/users`,
      }),
  },
  {
    key: "billing-webhook-alert",
    sendSite: "billing-webhook-alert",
    audience: "operator-english",
    sourcePath: "ee/subscription/process-lemon-squeezy-webhook.interactor.ts",
    templatePath: "components/emails/billing-webhook-alert.tsx",
    template: BillingWebhookAlert,
    expectedText: () => "Second subscription for a workspace",
    render: (locale) =>
      createElement(BillingWebhookAlert, {
        ...previewLayoutProps(locale),
        reason: "duplicate",
        eventName: "subscription_updated",
        subscriptionId: "100000001",
        workspaceId: "00000000-0000-4000-8000-000000000001",
        workspaceName: "Hoffmann Consulting",
        otherSubscriptionId: "200000002",
      }),
  },
  {
    key: "company-invite",
    sendSite: "company-invite",
    audience: "recipient-localized",
    sourcePath: "features/company/invite-users-by-email.interactor.ts",
    templatePath: "components/emails/company-invite.tsx",
    template: CompanyInvite,
    expectedText: (locale) => catalog(locale).CompanyInvite.subject,
    render: (locale) => {
      const copy = catalog(locale).CompanyInvite;
      return createElement(CompanyInvite, {
        ...previewLayoutProps(locale),
        inviteLink: `${PREVIEW_BASE_URL}/invitation/synthetic-preview-token`,
        subject: copy.subject,
        preview: withInviter(copy.preview),
        intro: withInviter(copy.intro),
        cta: copy.cta,
        fallback: copy.fallback,
      });
    },
  },
  {
    key: "contact-inquiry",
    sendSite: "contact-inquiry",
    audience: "operator-english",
    sourcePath: "features/contact/send-contact-inquiry.interactor.ts",
    templatePath: "components/emails/contact-inquiry.tsx",
    template: ContactInquiry,
    expectedText: () => "New contact inquiry",
    render: (locale) =>
      createElement(ContactInquiry, {
        ...previewLayoutProps(locale),
        name: "Sofia Example",
        email: "sofia@example.test",
        company: "Example Studio",
        message: "I would like to learn how Customermates can support our synthetic preview team.",
      }),
  },
  {
    key: "feedback",
    sendSite: "feedback",
    audience: "operator-english",
    sourcePath: "features/feedback/feedback.creator.ts",
    templatePath: "components/emails/feedback.tsx",
    template: Feedback,
    expectedText: () => "General Feedback",
    render: (locale) =>
      createElement(Feedback, {
        ...previewLayoutProps(locale),
        feedback: "The new account recovery flow is clear and easy to follow.",
        userEmail: "sofia@example.test",
        userName: "Sofia Example",
        subject: "General Feedback",
      }),
  },
  {
    key: "trial-welcome",
    sendSite: "trial-welcome",
    audience: "recipient-localized",
    sourcePath: "ee/lifecycle/send-welcome-and-demo.interactor.ts",
    templatePath: "components/emails/trial-welcome.tsx",
    template: TrialWelcome,
    expectedText: (locale) => catalog(locale).TrialWelcome.title,
    render: (locale) => {
      const copy = catalog(locale).TrialWelcome;
      return createElement(TrialWelcome, {
        ...previewLayoutProps(locale),
        ...copy,
        greeting: withFirstName(copy.greeting),
      });
    },
  },
  {
    key: "trial-extension-offer",
    sendSite: "trial-extension-offer",
    audience: "recipient-localized",
    sourcePath: "ee/lifecycle/send-trial-extension-offer.interactor.ts",
    templatePath: "components/emails/trial-expired-offer.tsx",
    template: TrialExpiredOffer,
    expectedText: (locale) => catalog(locale).TrialExpiredOffer.title,
    render: (locale) => {
      const copy = catalog(locale).TrialExpiredOffer;
      return createElement(TrialExpiredOffer, {
        ...previewLayoutProps(locale),
        ...copy,
        greeting: withFirstName(copy.greeting),
        href: `${PREVIEW_BASE_URL}/contact`,
      });
    },
  },
  {
    key: "subscription-inactivation-notice",
    sendSite: "subscription-inactivation-notice",
    audience: "recipient-localized",
    sourcePath: "ee/lifecycle/deactivate-users-after-subscription-grace-period.interactor.ts",
    templatePath: "components/emails/subscription-inactivation-notice.tsx",
    template: SubscriptionInactivationNotice,
    expectedText: (locale) => catalog(locale).SubscriptionInactivationNotice.title,
    render: (locale) =>
      localizedInactivation(SubscriptionInactivationNotice, locale, catalog(locale).SubscriptionInactivationNotice),
  },
  {
    key: "plan-pause-notice",
    sendSite: "plan-pause-notice",
    audience: "recipient-localized",
    sourcePath: "ee/subscription/sync-free-plan-pauses.interactor.ts",
    templatePath: "components/emails/plan-pause-notice.tsx",
    template: PlanPauseNotice,
    expectedText: (locale) => catalog(locale).PlanPauseNotice.title,
    render: (locale) => {
      const copy = catalog(locale).PlanPauseNotice;
      return createElement(PlanPauseNotice, {
        ...previewLayoutProps(locale),
        ...copy,
        greeting: withFirstName(copy.greeting),
        body: copy.bodyNamed.replace("{workspace}", "Northwind Studio").replace("{owner}", "Alex Morgan"),
        subject: copy.subjectNamed.replace("{workspace}", "Northwind Studio"),
        href: `${PREVIEW_BASE_URL}/auth/signin`,
      });
    },
  },
  {
    key: "accounts-removed-notice",
    sendSite: "accounts-removed-notice",
    audience: "recipient-localized",
    sourcePath: "ee/messaging/connect/delete-accounts-for-plan.interactor.ts",
    templatePath: "components/emails/accounts-removed-notice.tsx",
    template: AccountsRemovedNotice,
    expectedText: (locale) => catalog(locale).AccountsRemovedNotice.title,
    render: (locale) => {
      const messages = catalog(locale);
      const copy = messages.AccountsRemovedNotice;
      const accounts = `${messages.Common.providers.linkedin} (Sofia), ${messages.Common.providers.google} (sofia@example.test)`;
      return createElement(AccountsRemovedNotice, {
        ...previewLayoutProps(locale),
        ...copy,
        greeting: withFirstName(copy.greeting),
        body: copy.body.replace("{accounts}", accounts).replace("{plan}", messages.Subscription.planNames.pro),
        href: `${PREVIEW_BASE_URL}/settings/connections`,
      });
    },
  },
  {
    key: "workspace-removal-notice",
    sendSite: "workspace-removal-notice",
    audience: "recipient-localized",
    sourcePath: "features/workspace/remove-workspace-member.interactor.ts",
    templatePath: "components/emails/workspace-removal-notice.tsx",
    template: WorkspaceRemovalNotice,
    expectedText: (locale) => catalog(locale).WorkspaceRemovalNotice.title,
    render: (locale) => {
      const copy = catalog(locale).WorkspaceRemovalNotice;
      return createElement(WorkspaceRemovalNotice, {
        ...previewLayoutProps(locale),
        ...copy,
        greeting: withFirstName(copy.greeting),
        body: withWorkspace(copy.body),
        rejoin: withWorkspace(copy.rejoin),
        subject: withWorkspace(copy.subject),
        href: `${PREVIEW_BASE_URL}/auth/signin`,
      });
    },
  },
  {
    key: "notification-email",
    sendSite: "notification-email",
    audience: "recipient-localized",
    sourcePath: "features/notifications/email-notification-mailer.ts",
    templatePath: "components/emails/notification-email.tsx",
    template: NotificationEmail,
    expectedText: (locale) => catalog(locale).NotificationEmail.title,
    render: (locale) => {
      const copy = catalog(locale).NotificationEmail;
      return createElement(NotificationEmail, {
        ...previewLayoutProps(locale),
        greeting: withFirstName(copy.greeting),
        intro: copy.digestIntro,
        items: [{ title: "Hoffmann Consulting", body: "Follow-up" }],
        cta: copy.cta,
        href: `${PREVIEW_BASE_URL}/records`,
        footerReason: createTranslator({
          locale,
          messages: catalog(locale),
          namespace: "NotificationEmail",
        })("footerReason", { count: 1, sources: "Hoffmann Consulting" }),
        turnOffLinks: [
          { label: copy.turnOffKind, href: `${PREVIEW_BASE_URL}/api/notifications/unsubscribe?token=preview` },
        ],
        manage: { label: copy.manageNotifications, href: `${PREVIEW_BASE_URL}/settings/profile` },
        subject: copy.digestSubject,
        title: copy.title,
      });
    },
  },
  {
    key: "booking-email",
    sendSite: "booking-email",
    audience: "recipient-localized",
    sourcePath: "ee/calendar/booking-mailer.ts",
    templatePath: "components/emails/booking-email.tsx",
    template: BookingEmail,
    expectedText: (locale) => catalog(locale).BookingEmail.confirmedTitle,
    render: (locale) => {
      const copy = catalog(locale).BookingEmail;
      const when = localizedDate(locale, "2026-11-20T09:00:00.000Z");
      const named = (value: string) =>
        value.replace("{page}", "Intro call").replace("{host}", "Anna Müller").replace("{date}", when);
      return createElement(BookingEmail, {
        ...previewLayoutProps(locale),
        brandName: "Hoffmann Consulting",
        subject: named(copy.confirmedSubject),
        title: copy.confirmedTitle,
        greeting: copy.greeting.replace("{name}", PREVIEW_FIRST_NAME),
        intro: named(copy.confirmedIntro),
        details: [
          { label: copy.labelWhen, value: when },
          { label: copy.labelHost, value: "Anna Müller" },
        ],
        manage: { label: copy.manage, href: `${PREVIEW_BASE_URL}/book/manage/synthetic-preview-token` },
        accent: null,
        footer: withWorkspace(copy.footer),
      });
    },
  },
  {
    key: "legal-document-notice-contract",
    sendSite: "legal-document-notice",
    audience: "recipient-localized",
    sourcePath: "ee/lifecycle/send-legal-document-notices.interactor.ts",
    templatePath: "components/emails/legal-document-notice-contract.tsx",
    template: LegalDocumentNoticeContract,
    expectedText: (locale) => catalog(locale).LegalDocumentNotice.contractTitle,
    render: (locale) => {
      const copy = catalog(locale).LegalDocumentNotice;
      const supplierDeadline = localizedDate(locale, "2026-08-20T00:00:00.000Z");
      return createElement(LegalDocumentNoticeContract, {
        ...previewLayoutProps(locale),
        body: copy.contractBody,
        deadline: localizedDate(locale, "2026-08-24T00:00:00.000Z"),
        deadlineLabel: copy.contractDeadlineLabel,
        documents: legalDocuments(locale, ["terms", "dpa", "privacy", "subprocessors"]),
        greeting: withFirstName(copy.greeting),
        objections: [
          copy.contractObjection,
          copy.subprocessorObjectionWithDeadline.replace("{deadline}", supplierDeadline),
        ],
        signoff: copy.signoff,
        subject: copy.contractSubject,
        title: copy.contractTitle,
      });
    },
  },
  {
    key: "legal-document-notice-information",
    sendSite: "legal-document-notice",
    audience: "recipient-localized",
    sourcePath: "ee/lifecycle/send-legal-document-notices.interactor.ts",
    templatePath: "components/emails/legal-document-notice-information.tsx",
    template: LegalDocumentNoticeInformation,
    expectedText: (locale) => catalog(locale).LegalDocumentNotice.informationTitle,
    render: (locale) => {
      const copy = catalog(locale).LegalDocumentNotice;
      return createElement(LegalDocumentNoticeInformation, {
        ...previewLayoutProps(locale),
        body: copy.informationBody,
        deadline: localizedDate(locale, "2026-08-20T00:00:00.000Z"),
        deadlineLabel: copy.subprocessorDeadlineLabel,
        documents: legalDocuments(locale, ["privacy", "subprocessors"]),
        greeting: withFirstName(copy.greeting),
        objections: [copy.subprocessorObjection],
        signoff: copy.signoff,
        subject: copy.informationSubject,
        title: copy.informationTitle,
      });
    },
  },
] as const satisfies readonly PreviewDefinition[];

function productionEmailSends(): string[] {
  return ["app", "core", "ee", "features"]
    .flatMap((directory) =>
      walkFiles(
        join(ROOT, directory),
        (path) => /\.(?:ts|tsx)$/.test(path) && !path.includes("/__tests__/") && !path.includes(".test."),
      ),
    )
    .flatMap((path) =>
      [...readFileSync(path, "utf8").matchAll(/\bemailService\.send\s*\(/g)].map(() => relative(ROOT, path)),
    )
    .sort();
}

function topLevelTemplates(): string[] {
  return readdirSync(join(ROOT, "components/emails"))
    .filter((name) => name.endsWith(".tsx"))
    .map((name) => `components/emails/${name}`)
    .sort();
}

function discoveredPreviewEntries(): string[] {
  const emailsRoot = join(ROOT, "components/emails");

  return walkFiles(emailsRoot, (path) => {
    const relativePath = relative(emailsRoot, path);
    const directories = relativePath.split(sep).slice(0, -1);
    if (directories.some((directory) => directory.startsWith("_") || directory === "static")) return false;
    if (![".js", ".jsx", ".tsx"].includes(extname(path))) return false;

    const fileContents = readFileSync(path, "utf8");
    return (
      /\bexport\s+default\b/m.test(fileContents) ||
      /\bmodule\.exports\s*=/m.test(fileContents) ||
      /\bexport\s+\{[^}]*\bdefault\b[^}]*\}/m.test(fileContents)
    );
  })
    .map((path) => relative(emailsRoot, path))
    .sort();
}

function localesFor(definition: PreviewDefinition): readonly AppLocale[] {
  return definition.audience === "operator-english" ? [DEFAULT_LOCALE] : APP_LOCALES;
}

const LOCALIZED_PREVIEW_CASES = EMAIL_PREVIEW_CASES.flatMap((definition) =>
  localesFor(definition).map((locale) => ({ definition, locale })),
);

describe("transactional email preview inventory", () => {
  it("maps all 18 production send sites onto 19 production templates", () => {
    expect(EMAIL_PREVIEW_CASES).toHaveLength(19);
    expect(new Set(EMAIL_PREVIEW_CASES.map(({ key }) => key)).size).toBe(19);
    expect(new Set(EMAIL_PREVIEW_CASES.map(({ sendSite }) => sendSite)).size).toBe(18);
    expect(new Set(EMAIL_PREVIEW_CASES.map(({ templatePath }) => templatePath)).size).toBe(19);
    expect(EMAIL_PREVIEW_CASES.map(({ templatePath }) => templatePath).sort()).toEqual(topLevelTemplates());
  });

  it("pins every template to an existing send source that imports it", () => {
    for (const definition of EMAIL_PREVIEW_CASES) {
      const source = join(ROOT, definition.sourcePath);
      const template = join(ROOT, definition.templatePath);
      expect(existsSync(source), definition.sourcePath).toBe(true);
      expect(existsSync(template), definition.templatePath).toBe(true);
      expect(
        readFileSync(source, "utf8"),
        `${definition.sourcePath} does not import ${definition.templatePath}`,
      ).toContain(`@/${definition.templatePath.replace(/\.tsx$/, "")}`);
    }
  });

  it("reverse-inventories every production EmailService send call", () => {
    const sendSites = new Map<string, string>();
    for (const definition of EMAIL_PREVIEW_CASES) {
      const existingSource = sendSites.get(definition.sendSite);
      if (existingSource) expect(definition.sourcePath).toBe(existingSource);
      else sendSites.set(definition.sendSite, definition.sourcePath);
    }

    expect([...sendSites.values()].sort()).toEqual(productionEmailSends());
  });

  it("keeps recipient localization and internal English explicit", () => {
    expect(EMAIL_PREVIEW_CASES.filter(({ audience }) => audience === "recipient-localized")).toHaveLength(15);
    expect(EMAIL_PREVIEW_CASES.filter(({ audience }) => audience === "operator-english")).toHaveLength(4);
  });

  it("discovers all 19 top-level production templates", () => {
    expect(discoveredPreviewEntries()).toEqual(
      EMAIL_PREVIEW_CASES.map(({ templatePath }) => templatePath.replace("components/emails/", "")).sort(),
    );
    expect(existsSync(join(ROOT, "components/emails/static/customermates-icon.svg"))).toBe(true);
    expect(readFileSync(join(ROOT, "components/emails/static/customermates-icon.svg"), "utf8")).toBe(
      readFileSync(join(ROOT, "public/images/light/customermates-square.svg"), "utf8"),
    );
  });

  it.each(EMAIL_PREVIEW_CASES)("renders the $templatePath template from its real PreviewProps", async (definition) => {
    expect(definition.template.PreviewProps, definition.templatePath).toBeDefined();

    const actual = await render(
      createElement(definition.template as PreviewTemplate, definition.template.PreviewProps ?? {}),
    );

    expect(actual, definition.templatePath).toMatch(/<html[^>]*\blang="en"/i);
    expect(actual).toContain("/static/customermates-icon.svg");
    expect(actual).not.toContain("/images/email/customermates-icon@2x.png");
    expect(actual).not.toMatch(/\{(?:firstName|inviterName|accounts|plan|deadline|workspace)\}/);
  });
});

describe("transactional email preview rendering", () => {
  it("covers every behavior in each of its locales", () => {
    expect(LOCALIZED_PREVIEW_CASES).toHaveLength(124);
  });

  it.each(LOCALIZED_PREVIEW_CASES)(
    "renders the $definition.key behavior in $locale",
    async ({ definition, locale }) => {
      const fixture = definition.render(locale);
      const html = await render(fixture);
      const plainText = await render(fixture, { plainText: true });

      expect(html, `${definition.key}/${locale}`).toMatch(new RegExp(`<html[^>]*\\blang="${locale}"`, "i"));
      expect(html).toContain("/static/customermates-icon.svg");
      expect(html).not.toContain("/images/email/customermates-icon@2x.png");
      expect(html).not.toMatch(/\{(?:firstName|inviterName|accounts|plan|deadline|workspace)\}/);
      expect(html).not.toContain("jane@example.com");
      expect(html, "without its style this line runs into its neighbour").not.toMatch(LINE_BY_STYLE_ALONE);
      expect(plainText.toLocaleLowerCase()).toContain(definition.expectedText(locale).toLocaleLowerCase());

      if (definition.sendSite === "legal-document-notice") {
        const currentVersions = Object.values(LEGAL_DOCUMENT_VERSIONS);
        const localizedVersions = currentVersions.map((version) => localizedDate(locale, version));

        expect(
          localizedVersions.some((date) => plainText.includes(date)),
          `${definition.key}/${locale} renders no current version as a localized date`,
        ).toBe(true);
        for (const version of currentVersions) expect(plainText).not.toContain(version);
        expect(plainText).not.toContain("2026-08-07");
      }
    },
  );

  it.each(EMAIL_PREVIEW_CASES.filter(({ audience }) => audience === "operator-english"))(
    "forces the internal $key preview to English",
    async (definition) => {
      const html = await render(definition.render(DEFAULT_LOCALE));
      expect(html).toMatch(/<html[^>]*\blang="en"/i);
      expect(html).toContain("The source-available CRM for client follow-up");
    },
  );

  it("keeps the legal contract and information emails semantically distinct", async () => {
    const contractDefinition = EMAIL_PREVIEW_CASES.find(({ key }) => key === "legal-document-notice-contract");
    const informationDefinition = EMAIL_PREVIEW_CASES.find(({ key }) => key === "legal-document-notice-information");
    if (!contractDefinition || !informationDefinition) throw new Error("Legal email preview definitions are missing");

    const contract = await render(contractDefinition.render("en"));
    const information = await render(informationDefinition.render("en"));

    expect(contract).not.toBe(information);
    expect(contract).toContain(enMessages.LegalDocumentNotice.contractTitle);
    expect(contract).toContain(enMessages.LegalDocumentNotice.contractDeadlineLabel);
    expect(contract).toContain('href="https://preview.example.test/terms"');
    expect(contract).toContain('href="https://preview.example.test/dpa"');
    expect(information).toContain(enMessages.LegalDocumentNotice.informationTitle);
    expect(information).toContain(enMessages.LegalDocumentNotice.subprocessorDeadlineLabel);
    expect(information).not.toContain('href="https://preview.example.test/terms"');
    expect(information).not.toContain('href="https://preview.example.test/dpa"');
  });

  it("keeps production delivery on the absolute public email asset", async () => {
    const html = await render(
      createElement(
        EmailLayout,
        {
          layoutCopy: {
            country: "Germany",
            tagline: "Synthetic production render",
          },
          locale: "en",
          title: "Production asset contract",
        },
        "Body",
      ),
    );

    expect(html).toContain('src="http://localhost:4000/images/email/customermates-icon@2x.png"');
  });
});
