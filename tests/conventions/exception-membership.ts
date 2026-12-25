import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { type RegistryShape, exceptionNamedConstants, registryMembers } from "./exception-registry";
import { OPEN_PLACES_FOLDER, risenPlaces } from "./open-places";
import { readBaseSource, readMergeBaseSource, reviewBaseSha } from "./review-base";
import { REPO_ROOT } from "./walk";

const CONVENTIONS = "tests/conventions";

type Registry = RegistryShape & { name: string; base?: { file: string; name: string } };

const registries = (...names: string[]): Registry[] => names.map((name) => ({ name }));

export const REGISTRY_FILES: Readonly<Record<string, readonly Registry[]>> = {
  "background-tenant-boundary.test.ts": registries("UNAUTHENTICATED_TENANT_EXCEPTIONS"),
  "design-system.test.ts": registries(
    "RADIX_PRIMITIVE_ALLOWLIST",
    "COLOR_EXEMPTIONS",
    "INLINE_SVG_EXEMPTIONS",
    "NATIVE_TITLE_EXEMPTIONS",
  ),
  "design-unification.test.ts": registries(
    "TABLE_ROW_MENU_EXEMPTIONS",
    "NON_STANDARD_CHIP_ALLOWLIST",
    "HAND_BUILT_REVEAL_ALLOWLIST",
  ),
  "form-footer-actions.test.ts": registries("EXEMPT", "SAVE_LIKE_KEY_EXEMPT"),
  "raw-sql-tenancy.test.ts": registries("ALLOWLIST"),
  "ui-wording.test.ts": registries("SHARED_ACTION_WORD_EXEMPTIONS", "GERMAN_TERM_EXEMPTIONS"),
  "i18n-parity.test.ts": registries("ALLOWED_LOCALIZED_NUMBERS", "ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS"),
  "interactor-error-contract.test.ts": [
    ...registries("CLIENT_ACCESS_ERROR_ALLOWLIST"),
    {
      name: "UNDECORATED_ALLOWLIST",
      base: { file: "operator-access-boundary.test.ts", name: "UNDECORATED_ALLOWLIST" },
    },
  ],
  "locale-consumer-audit.test.ts": registries(
    "ALLOWED",
    "ALLOWED_AMBIENT_FORMATTING_SITES",
    "ALLOWED_VISIBLE_COPY_SITES",
    "ALLOWED_LOCALE_KEYED_TABLES",
  ),
  "di-boundaries.test.ts": registries("STEP_REPOSITORY_ALLOWLIST"),
  "migration-order.test.ts": registries("SHARED_TIMESTAMP_EXCEPTIONS"),
  "docs-fixed-host.test.ts": registries("ALLOWED"),
  "overlay-contract.test.ts": registries("FIXED_SURFACE_ALLOWLIST", "DETACHED_PANEL_EXEMPTIONS"),
  "native-controls.test.ts": registries("CLICK_AREA_EXCEPTIONS", "HANDLE_EXCEPTIONS"),
  "page-state-contract.test.ts": registries("PAGE_VIEW_SWITCH_EXCEPTIONS"),
  "prisma-tenant-fk.test.ts": registries("TENANT_FK_ALLOWLIST", "TENANT_KEY_EXCEPTIONS"),
  "radix-id-references.test.ts": registries("PANELLESS_SEGMENT_ALLOWLIST"),
  "rest-openapi-coverage.test.ts": registries("SPEC_EXEMPT_PATHS"),
  "runtime-console.test.ts": registries("ALLOWED_CALLS"),
  "tenant-write-scoping.test.ts": registries("GUARD_EXEMPT_MODELS"),
};

const RULE_PARAMETER_CONSTANTS: Readonly<Record<string, string>> = {
  "design-system.test.ts#TITLE_EXEMPT_TAGS":
    "applicability: iframe, svg and its title element need a title attribute or element, it is not a tooltip",
  "exception-membership.ts#REVIEWED_EXCEPTION_ALLOWLIST":
    "the reviewed-addition ledger of this check; the pipeline allowlist count rejects its growth",
  "public-vocabulary.test.ts#APP_TYPE_EXEMPT_PLACES":
    "applicability: the documentation and the card inside the app show the type of the app, not the one of the public pages",
  "raw-sql-tenancy.test.ts#ALLOWLIST_CEILING": "a size ceiling, not a member list",
  "walk.ts#SKIPPED_NAMES": "dependencies, build output and run artifacts that are not repository sources",
  "walk.ts#SKIPPED_PATHS": "generated routes and folders at the root that are not repository sources",
};

const RAW_SQL_REASON_IN_TEST = "unresolved C06: the reason is the entry's value in raw-sql-tenancy.test.ts";
const TENANT_KEY_REASON_IN_TEST = "unresolved C06: the reason is the entry's value in prisma-tenant-fk.test.ts";
const NATIVE_CONTROL_REASON_IN_TEST = "justified: the reason is the entry's value in native-controls.test.ts";
const PAGE_VIEW_SWITCH_FOLLOW_UP =
  "unresolved C02: a page view without its own page-state switch, found when the list became a glob on 2026-12-14";
const STEP_REPOSITORY_FOLLOW_UP =
  "unresolved C06: workflow steps call repository getters directly; wrapping them in @SystemInteractor classes or changing the rule in architecture.md is open";
const CLIENT_ACCESS_ERROR_FOLLOW_UP =
  "unresolved C12: a client store throws a server access error to steer a toast; replacing it with a typed result is its own change";
const DETACHED_PANEL_REASON =
  "unresolved C01: a label or decoration placed outside its anchor, not a dropdown panel; the class-order-free check of 2026-12-14 found it";
const SHARED_TIMESTAMP_REASON =
  "unresolved C06: two applied migrations share a timestamp; the rule of 2026-12-14 stops new pairs, renaming applied ones is not safe";
const PANELLESS_SEGMENT_FOLLOW_UP =
  "unresolved C01: setting controls: false removes an aria-controls that screen readers announce, a visible change for its own pull request";

const REVIEWED_EXCEPTION_ALLOWLIST: Readonly<Record<string, string>> = {
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: fr:NavigationBar.notifications":
    "unresolved C09: French uses the English word notifications for the sidebar entry like every other locale uses its plain noun",
  "i18n-parity.test.ts#ALLOWED_LOCALIZED_NUMBERS: pl:AgentChat.activity.consequence.recordsDelete":
    "unresolved C09: Polish declines the sentence in four plural branches, each carrying the 30 days",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: nl:AgentChat.activity.counted.records":
    "unresolved C09: Dutch uses the English loanword or unit (record, filter, tone of voice)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: fr:AgentChat.activity.counted.messages":
    "unresolved C09: French spells the plural count of conversations exactly as English does",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: fr:DataView.views.conversationCount":
    "unresolved C09: French spells the plural count of conversations exactly as English does",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: it:DocsSidebar.selfHosting":
    "unresolved C09: Italian uses the English word self-hosting",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: pt:Automations.agent.runnerOffline":
    "unresolved C09: Portuguese, Polish and Dutch use the English words offline and agent",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: pl:Automations.agent.runnerOffline":
    "unresolved C09: Portuguese, Polish and Dutch use the English words offline and agent",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: pl:Automations.canvas.runtime.mate":
    "unresolved C09: Portuguese, Polish and Dutch use the English words offline and agent",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: nl:Automations.agent.runnerOffline":
    "unresolved C09: Portuguese, Polish and Dutch use the English words offline and agent",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: nl:Automations.canvas.runtime.mate":
    "unresolved C09: Portuguese, Polish and Dutch use the English words offline and agent",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: nl:Common.filters.palette.appliedCount":
    "unresolved C09: Dutch uses the English loanword or unit (record, filter, tone of voice)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: nl:ConnectedAccountsCard.channels.linkedinClassic":
    "unresolved C09: product or brand name, URL or person name identical in every language (locale launch)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: nl:ConnectedAccountsCard.channels.linkedinRecruiter":
    "unresolved C09: product or brand name, URL or person name identical in every language (locale launch)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: nl:ConnectedAccountsCard.channels.linkedinSalesNavigator":
    "unresolved C09: product or brand name, URL or person name identical in every language (locale launch)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: nl:ConnectedAccountsCard.emailFontFamilies.monospace":
    "unresolved C09: product or brand name, URL or person name identical in every language (locale launch)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: nl:ConnectedAccountsCard.emailLogoPlaceholder":
    "unresolved C09: product or brand name, URL or person name identical in every language (locale launch)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: nl:ContactPage.form.founderName":
    "unresolved C09: product or brand name, URL or person name identical in every language (locale launch)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: nl:DataView.views.recordCount":
    "unresolved C09: Dutch uses the English loanword or unit (record, filter, tone of voice)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: nl:DocsSidebar.openapi":
    "unresolved C09: product or brand name, URL or person name identical in every language (locale launch)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: nl:NavigationBar.public.linkedinCrm":
    "unresolved C09: product or brand name, URL or person name identical in every language (locale launch)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: nl:NavigationBar.public.providerSlack":
    "unresolved C09: product or brand name, URL or person name identical in every language (locale launch)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: nl:NavigationBar.public.whatsappCrm":
    "unresolved C09: product or brand name, URL or person name identical in every language (locale launch)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: nl:OnboardingPlaybooks.pages.toneOfVoice":
    "unresolved C09: Dutch uses the English loanword or unit (record, filter, tone of voice)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: nl:OnboardingWizard.ai.choices.claudeDesktop":
    "unresolved C09: product or brand name, URL or person name identical in every language (locale launch)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: nl:OnboardingWizard.ai.choices.openai":
    "unresolved C09: product or brand name, URL or person name identical in every language (locale launch)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: nl:Planner.filterCount":
    "unresolved C09: Dutch uses the English loanword or unit (record, filter, tone of voice)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: nl:RecordCalendarWidgets.dayLabelWithSum":
    "unresolved C09: Dutch uses the English loanword or unit (record, filter, tone of voice)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: nl:RecordModel.graph.accountUnit":
    "unresolved C09: Dutch uses the English loanword or unit (record, filter, tone of voice)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: nl:RecordModel.graph.recordUnit":
    "unresolved C09: Dutch uses the English loanword or unit (record, filter, tone of voice)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: nl:RecordWidgets.numberRecords":
    "unresolved C09: Dutch uses the English loanword or unit (record, filter, tone of voice)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: nl:Trash.kindInList":
    "unresolved C09: Dutch uses the English loanword or unit (record, filter, tone of voice)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: nl:Trash.permanentRecords":
    "unresolved C09: Dutch uses the English loanword or unit (record, filter, tone of voice)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: pl:ConnectedAccountsCard.channels.linkedinClassic":
    "unresolved C09: product or brand name, URL or person name identical in every language (locale launch)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: pl:ConnectedAccountsCard.emailLogoPlaceholder":
    "unresolved C09: product or brand name, URL or person name identical in every language (locale launch)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: pl:ContactPage.form.founderName":
    "unresolved C09: product or brand name, URL or person name identical in every language (locale launch)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: pl:DocsSidebar.openapi":
    "unresolved C09: product or brand name, URL or person name identical in every language (locale launch)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: pl:OnboardingWizard.ai.choices.claudeDesktop":
    "unresolved C09: product or brand name, URL or person name identical in every language (locale launch)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: pl:OnboardingWizard.ai.choices.openai":
    "unresolved C09: product or brand name, URL or person name identical in every language (locale launch)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: pt:ConnectedAccountsCard.channels.linkedinClassic":
    "unresolved C09: product or brand name, URL or person name identical in every language (locale launch)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: pt:ConnectedAccountsCard.emailLogoPlaceholder":
    "unresolved C09: product or brand name, URL or person name identical in every language (locale launch)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: pt:ContactPage.form.founderName":
    "unresolved C09: product or brand name, URL or person name identical in every language (locale launch)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: pt:DocsSidebar.openapi":
    "unresolved C09: product or brand name, URL or person name identical in every language (locale launch)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: pt:OnboardingWizard.ai.choices.claudeDesktop":
    "unresolved C09: product or brand name, URL or person name identical in every language (locale launch)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: pt:OnboardingWizard.ai.choices.openai":
    "unresolved C09: product or brand name, URL or person name identical in every language (locale launch)",
  "design-system.test.ts#RADIX_PRIMITIVE_ALLOWLIST: app/[locale]/(protected)/onboarding/wizard/components/setup/setup-choice-chips.tsx":
    "unresolved C01: onboarding setup chips use the raw Radix checkbox and radio group until they move to components/ui",
  "design-system.test.ts#COLOR_EXEMPTIONS: ee/messaging/email-settings.ts":
    "unresolved C01: email documents render without the app color tokens",
  "design-system.test.ts#COLOR_EXEMPTIONS: ee/messaging/email-styles.ts":
    "unresolved C01: email documents render without the app color tokens",
  "design-system.test.ts#COLOR_EXEMPTIONS: features/messaging/email-frame.tsx":
    "unresolved C01: email documents render without the app color tokens",
  "design-system.test.ts#INLINE_SVG_EXEMPTIONS: app/[locale]/(protected)/w/[workspace]/wiki/components/wiki-graph-canvas.tsx":
    "unresolved C01: data graphic or illustration, not an icon",
  "design-system.test.ts#INLINE_SVG_EXEMPTIONS: app/[locale]/(protected)/w/[workspace]/dashboard/components/widget-display-type-picker.tsx":
    "unresolved C01: data graphic or illustration, not an icon",
  "design-system.test.ts#INLINE_SVG_EXEMPTIONS: app/components/agent-chat/usage-ring.tsx":
    "unresolved C01: data graphic or illustration, not an icon",
  "design-system.test.ts#INLINE_SVG_EXEMPTIONS: components/ai-connection/ai-client-logo.tsx":
    "unresolved C01: third-party brand mark in its own brand colors",
  "design-system.test.ts#NATIVE_TITLE_EXEMPTIONS: components/shared/locale-menu.tsx":
    "unresolved C01: no-JS language menu on public pages, outside the product UI",
  "design-unification.test.ts#TABLE_ROW_MENU_EXEMPTIONS: app/[locale]/(protected)/operator/components/users/operator-users-page-view.tsx":
    "unresolved C02: owner decides the operator row menu for guarded deletion",
  "design-unification.test.ts#TABLE_ROW_MENU_EXEMPTIONS: app/[locale]/(protected)/operator/components/workspaces/operator-workspaces-page-view.tsx":
    "unresolved C02: owner decides the operator row menu for guarded deletion",
  "design-unification.test.ts#NON_STANDARD_CHIP_ALLOWLIST: app/[locale]/(protected)/w/[workspace]/inbox/components/thread-settings.tsx":
    "unresolved C02: owner decides chip or Button; a fix changes the toolbar look",
  "design-unification.test.ts#HAND_BUILT_REVEAL_ALLOWLIST: components/data-view/column-resize-handle.tsx":
    "unresolved C02: resize and row-menu reveals need active-drag and coarse-pointer states",
  "design-unification.test.ts#HAND_BUILT_REVEAL_ALLOWLIST: components/data-view/row-actions.tsx":
    "unresolved C02: resize and row-menu reveals need active-drag and coarse-pointer states",
  "design-unification.test.ts#HAND_BUILT_REVEAL_ALLOWLIST: components/layout/resizable-panels.tsx":
    "unresolved C02: resize and row-menu reveals need active-drag and coarse-pointer states",
  "native-controls.test.ts#CLICK_AREA_EXCEPTIONS: app/[locale]/(protected)/w/[workspace]/dashboard/components/widget-card.tsx":
    NATIVE_CONTROL_REASON_IN_TEST,
  "native-controls.test.ts#CLICK_AREA_EXCEPTIONS: app/[locale]/(protected)/w/[workspace]/inbox/components/lazy-media.tsx":
    NATIVE_CONTROL_REASON_IN_TEST,
  "native-controls.test.ts#CLICK_AREA_EXCEPTIONS: app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/record-file-input.tsx":
    NATIVE_CONTROL_REASON_IN_TEST,
  "native-controls.test.ts#CLICK_AREA_EXCEPTIONS: app/[locale]/(public)/p/[token]/public-dashboard-view.tsx":
    NATIVE_CONTROL_REASON_IN_TEST,
  "native-controls.test.ts#CLICK_AREA_EXCEPTIONS: components/data-view/data-phone-rows.tsx":
    NATIVE_CONTROL_REASON_IN_TEST,
  "native-controls.test.ts#CLICK_AREA_EXCEPTIONS: components/marketing/homepage-viewport-video.tsx":
    NATIVE_CONTROL_REASON_IN_TEST,
  "native-controls.test.ts#CLICK_AREA_EXCEPTIONS: components/marketing/live-demo-link.tsx":
    NATIVE_CONTROL_REASON_IN_TEST,
  "native-controls.test.ts#HANDLE_EXCEPTIONS: components/data-view/column-resize-handle.tsx":
    NATIVE_CONTROL_REASON_IN_TEST,
  "native-controls.test.ts#HANDLE_EXCEPTIONS: components/shared/drag-handle.tsx": NATIVE_CONTROL_REASON_IN_TEST,
  "form-footer-actions.test.ts#EXEMPT: app/[locale]/(protected)/w/[workspace]/inbox/components/thread-reply-composer.tsx [rules: submit-button]":
    "unresolved C03: message composer whose submit sends the message",
  "form-footer-actions.test.ts#EXEMPT: app/[locale]/(protected)/w/[workspace]/settings/(account)/components/connect-upsell-modal.tsx [rules: cancel-label]":
    "unresolved C03: upgrade prompt; ConfirmDialog would replace its mobile drawer",
  "form-footer-actions.test.ts#EXEMPT: app/[locale]/(protected)/w/[workspace]/settings/(account)/components/connect-upsell-modal.tsx [rules: footer-primitive]":
    "unresolved C03: upgrade prompt; ConfirmDialog would replace its mobile drawer",
  "form-footer-actions.test.ts#EXEMPT: app/[locale]/(protected)/w/[workspace]/test/overlays/overlay-gallery.tsx [rules: confirm-primitive]":
    "unresolved C03: test gallery that renders the raw confirm primitive",
  "form-footer-actions.test.ts#SAVE_LIKE_KEY_EXEMPT: DataTransfer.recordImport.update":
    "unresolved C03: labels a different action than Save",
  "form-footer-actions.test.ts#SAVE_LIKE_KEY_EXEMPT: DataView.views.saveAsView":
    "unresolved C03: labels a different action than Save",
  "form-footer-actions.test.ts#SAVE_LIKE_KEY_EXEMPT: Editor.confirm":
    "unresolved C03: labels a different action than Save",
  "form-footer-actions.test.ts#SAVE_LIKE_KEY_EXEMPT: Inbox.compose.saveDraft":
    "unresolved C03: labels a different action than Save",
  "form-footer-actions.test.ts#SAVE_LIKE_KEY_EXEMPT: Inbox.compose.updateDraft":
    "unresolved C03: labels a different action than Save",
  "raw-sql-tenancy.test.ts#ALLOWLIST: ee/agent-chat/prisma-agent-chat.repository.ts:PrismaAgentChatRepo.admitsHostedAiGlobalSpend on AgentUsageEvent":
    RAW_SQL_REASON_IN_TEST,
  "raw-sql-tenancy.test.ts#ALLOWLIST: ee/agent-chat/prisma-agent-chat.repository.ts:PrismaAgentChatRepo.releaseStaleRetrievalReservations on AgentUsageEvent":
    RAW_SQL_REASON_IN_TEST,
  "raw-sql-tenancy.test.ts#ALLOWLIST: features/company/prisma-company.repository.ts:PrismaCompanyRepo.deleteWorkflowRunsUnscoped on workflow.${table}, workflow.workflow_runs":
    RAW_SQL_REASON_IN_TEST,
  "raw-sql-tenancy.test.ts#ALLOWLIST: ee/operator/prisma-operator.repository.ts:PrismaOperatorRepo.getUserSummaryUnscoped on AuthUser, User":
    RAW_SQL_REASON_IN_TEST,
  "raw-sql-tenancy.test.ts#ALLOWLIST: ee/operator/prisma-operator.repository.ts:PrismaOperatorRepo.listWorkspaceTagsUnscoped on Company":
    RAW_SQL_REASON_IN_TEST,
  "raw-sql-tenancy.test.ts#ALLOWLIST: features/records/prisma-record.repository.ts:PrismaRecordRepo.claimDueUnscoped on RecordOperation, RecordSchemaState":
    RAW_SQL_REASON_IN_TEST,
  "raw-sql-tenancy.test.ts#ALLOWLIST: features/user/prisma-user.repository.ts:PrismaUserRepo.findAuthUserCompanyIdForUpdateUnscoped on AuthUser":
    RAW_SQL_REASON_IN_TEST,
  "raw-sql-tenancy.test.ts#ALLOWLIST: prisma/seeds/run.ts:runSyntheticSeed on AgentMessage":
    RAW_SQL_REASON_IN_TEST,
  "raw-sql-tenancy.test.ts#ALLOWLIST: features/wiki/prisma-wiki-section.repository.ts:PrismaWikiSectionRepo.findCompaniesWithStaleSectionsUnscoped on WikiPage":
    RAW_SQL_REASON_IN_TEST,
  "prisma-tenant-fk.test.ts#TENANT_FK_ALLOWLIST: DocsSection":
    "unresolved C06: DocsSection replaces the reviewed DocsChunk table, the platform-wide docs corpus without companyId",
  "radix-id-references.test.ts#PANELLESS_SEGMENT_ALLOWLIST: app/[locale]/(protected)/w/[workspace]/notifications/components/notifications-page-view.tsx":
    PANELLESS_SEGMENT_FOLLOW_UP,
  "radix-id-references.test.ts#PANELLESS_SEGMENT_ALLOWLIST: app/[locale]/(protected)/w/[workspace]/settings/(account)/components/notification-preferences-card.tsx":
    PANELLESS_SEGMENT_FOLLOW_UP,
  "radix-id-references.test.ts#PANELLESS_SEGMENT_ALLOWLIST: app/components/notifications/notifications-panel.tsx":
    PANELLESS_SEGMENT_FOLLOW_UP,
  "radix-id-references.test.ts#PANELLESS_SEGMENT_ALLOWLIST: app/[locale]/(protected)/w/[workspace]/wiki/components/wiki-graph-view.tsx":
    PANELLESS_SEGMENT_FOLLOW_UP,
  "overlay-contract.test.ts#DETACHED_PANEL_EXEMPTIONS: app/[locale]/(protected)/w/[workspace]/calendar/components/planner-timeline.tsx":
    DETACHED_PANEL_REASON,
  "overlay-contract.test.ts#DETACHED_PANEL_EXEMPTIONS: app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/record-calendar-drag.tsx":
    DETACHED_PANEL_REASON,
  "overlay-contract.test.ts#DETACHED_PANEL_EXEMPTIONS: components/data-view/row-actions.tsx": DETACHED_PANEL_REASON,
  "overlay-contract.test.ts#DETACHED_PANEL_EXEMPTIONS: components/forms/form-control-row.tsx": DETACHED_PANEL_REASON,
  "overlay-contract.test.ts#DETACHED_PANEL_EXEMPTIONS: components/ui/sidebar.tsx": DETACHED_PANEL_REASON,
  "interactor-error-contract.test.ts#CLIENT_ACCESS_ERROR_ALLOWLIST: app/[locale]/(protected)/w/[workspace]/inbox/components/messaging-threads.store.ts":
    CLIENT_ACCESS_ERROR_FOLLOW_UP,
  "interactor-error-contract.test.ts#CLIENT_ACCESS_ERROR_ALLOWLIST: app/[locale]/(protected)/w/[workspace]/settings/(account)/components/connected-accounts.store.ts":
    CLIENT_ACCESS_ERROR_FOLLOW_UP,
  "background-tenant-boundary.test.ts#UNAUTHENTICATED_TENANT_EXCEPTIONS: scripts/record-scale-engine-local.ts":
    "unresolved C06: a local benchmark script dynamically imports tenant-context; the dynamic-import check of 2026-12-14 found it",
  "di-boundaries.test.ts#STEP_REPOSITORY_ALLOWLIST: workflows/agent-turn.ts": STEP_REPOSITORY_FOLLOW_UP,
  "di-boundaries.test.ts#STEP_REPOSITORY_ALLOWLIST: workflows/reconcile-routine-runs.ts": STEP_REPOSITORY_FOLLOW_UP,
  "page-state-contract.test.ts#PAGE_VIEW_SWITCH_EXCEPTIONS: app/[locale]/(protected)/operator/components/usage/operator-usage-page-view.tsx":
    PAGE_VIEW_SWITCH_FOLLOW_UP,
  "page-state-contract.test.ts#PAGE_VIEW_SWITCH_EXCEPTIONS: app/[locale]/(protected)/w/[workspace]/calendar/components/planner-page-view.tsx":
    PAGE_VIEW_SWITCH_FOLLOW_UP,
  "page-state-contract.test.ts#PAGE_VIEW_SWITCH_EXCEPTIONS: app/[locale]/(protected)/w/[workspace]/configure/components/configure-page-view.tsx":
    PAGE_VIEW_SWITCH_FOLLOW_UP,
  "page-state-contract.test.ts#PAGE_VIEW_SWITCH_EXCEPTIONS: app/[locale]/(protected)/w/[workspace]/notifications/components/notifications-page-view.tsx":
    PAGE_VIEW_SWITCH_FOLLOW_UP,
  "page-state-contract.test.ts#PAGE_VIEW_SWITCH_EXCEPTIONS: app/[locale]/(protected)/w/[workspace]/settings/(account)/components/workspaces-page-view.tsx":
    PAGE_VIEW_SWITCH_FOLLOW_UP,
  "page-state-contract.test.ts#PAGE_VIEW_SWITCH_EXCEPTIONS: app/[locale]/(protected)/w/[workspace]/settings/(account)/components/connections-page-view.tsx":
    PAGE_VIEW_SWITCH_FOLLOW_UP,
  "page-state-contract.test.ts#PAGE_VIEW_SWITCH_EXCEPTIONS: app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/activity/activity-page-view.tsx":
    PAGE_VIEW_SWITCH_FOLLOW_UP,
  "migration-order.test.ts#SHARED_TIMESTAMP_EXCEPTIONS: 20260427000000": SHARED_TIMESTAMP_REASON,
  "migration-order.test.ts#SHARED_TIMESTAMP_EXCEPTIONS: 20261106120000": SHARED_TIMESTAMP_REASON,
  "migration-order.test.ts#SHARED_TIMESTAMP_EXCEPTIONS: 20261116120000": SHARED_TIMESTAMP_REASON,
  "migration-order.test.ts#SHARED_TIMESTAMP_EXCEPTIONS: 20261117120000": SHARED_TIMESTAMP_REASON,
  "prisma-tenant-fk.test.ts#TENANT_KEY_EXCEPTIONS: AuthUser": TENANT_KEY_REASON_IN_TEST,
  "prisma-tenant-fk.test.ts#TENANT_KEY_EXCEPTIONS: BillingUsageInterval": TENANT_KEY_REASON_IN_TEST,
  "prisma-tenant-fk.test.ts#TENANT_KEY_EXCEPTIONS: BillingUsageWorkspace": TENANT_KEY_REASON_IN_TEST,
  "prisma-tenant-fk.test.ts#TENANT_KEY_EXCEPTIONS: MessagingInboundEvent": TENANT_KEY_REASON_IN_TEST,
  "ui-wording.test.ts#SHARED_ACTION_WORD_EXEMPTIONS: AgentChat.approval.rejectAction":
    "unresolved C08: the cancel-label footer rule reserves Common.actions.cancel for the shared footer",
  "ui-wording.test.ts#GERMAN_TERM_EXEMPTIONS: Cancelled":
    "unresolved C08: German-only homonym the other locales do not distinguish",
  "ui-wording.test.ts#GERMAN_TERM_EXEMPTIONS: Contact":
    "unresolved C08: German-only homonym the other locales do not distinguish",
  "ui-wording.test.ts#GERMAN_TERM_EXEMPTIONS: Event":
    "unresolved C08: German-only homonym the other locales do not distinguish",
  "ui-wording.test.ts#GERMAN_TERM_EXEMPTIONS: Number":
    "unresolved C08: German-only homonym the other locales do not distinguish",
  "prisma-tenant-fk.test.ts#TENANT_FK_ALLOWLIST: PostalCode":
    "unresolved C06: GeoNames postal codes are public reference data shared by every workspace; no tenant owns a postal code",
  "prisma-tenant-fk.test.ts#TENANT_FK_ALLOWLIST: PostalCodeCountry":
    "unresolved C06: load state of the shared postal code directory per country, not data of any workspace",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: de:RecordWidgets.quarterLabel":
    "unresolved C09: valid cognate identical to English (policy conflict)",
  "i18n-parity.test.ts#ALLOWED_SOURCE_IDENTICAL_TRANSLATIONS: fr:EntityTimeline.types.configuration":
    "unresolved C09: valid cognate identical to English (policy conflict)",
  "runtime-console.test.ts#ALLOWED_CALLS: core/utils/audit-log.ts [info]":
    "unresolved C12: non-error audit events such as a workspace deletion need a structured server log, and the codebase has no logger for them",
  "rest-openapi-coverage.test.ts#SPEC_EXEMPT_PATHS: /v1/mcp/w/{workspaceId}":
    "unresolved C11: a workspace's MCP URL serves the MCP JSON-RPC transport of /v1/mcp, not a REST operation",
};

const git = (...args: string[]) =>
  execFileSync("git", args, {
    cwd: REPO_ROOT,
    encoding: "utf8",
    maxBuffer: 64 << 20,
    stdio: ["ignore", "pipe", "pipe"],
  });

type Move = [to: string, from: string];

const RENAME_SCAN_DIRECTORY = join(REPO_ROOT, ".runs", "conventions");
const RENAME_SCAN_LOCK_STALE_MS = 120_000;
const RENAME_SCAN_POLL_MS = 50;
const RENAME_SCAN_KEEP_MS = 24 * 60 * 60 * 1000;

const movesByBase = new Map<string, Move[]>();

function scanMoves(base: string): Move[] {
  return git("diff", "-M", "-l0", "--name-status", base)
    .split("\n")
    .filter((line) => line.startsWith("R"))
    .map((line): Move => {
      const [, from, to] = line.split("\t");
      return [to, from];
    });
}

function readMoves(file: string): Move[] | undefined {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Move[];
  } catch {
    return undefined;
  }
}

function isStaleLock(lock: string): boolean {
  try {
    return Date.now() - statSync(lock).mtimeMs > RENAME_SCAN_LOCK_STALE_MS;
  } catch {
    return false;
  }
}

function pruneOldScans(current: string) {
  for (const name of readdirSync(RENAME_SCAN_DIRECTORY)) {
    const path = join(RENAME_SCAN_DIRECTORY, name);
    const modified = statSync(path, { throwIfNoEntry: false })?.mtimeMs;
    if (path !== current && name.startsWith("renames-") && modified && Date.now() - modified > RENAME_SCAN_KEEP_MS)
      rmSync(path, { recursive: true, force: true });
  }
}

function sharedMoves(base: string): Move[] {
  const key = createHash("sha256")
    .update(base)
    .update(git("rev-parse", "HEAD"))
    .update(git("diff", "--no-renames", "--binary", "HEAD"))
    .digest("hex");
  const file = join(RENAME_SCAN_DIRECTORY, `renames-${key}.json`);
  const lock = `${file}.lock`;
  mkdirSync(RENAME_SCAN_DIRECTORY, { recursive: true });
  for (;;) {
    const cached = readMoves(file);
    if (cached) return cached;
    try {
      mkdirSync(lock);
    } catch {
      if (isStaleLock(lock)) rmSync(lock, { recursive: true, force: true });
      else Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, RENAME_SCAN_POLL_MS);
      continue;
    }
    try {
      const moves = scanMoves(base);
      const written = `${file}.${process.pid}`;
      writeFileSync(written, JSON.stringify(moves));
      renameSync(written, file);
      pruneOldScans(file);
      return moves;
    } finally {
      rmSync(lock, { recursive: true, force: true });
    }
  }
}

function verifiedMoves(): Move[] {
  const base = reviewBaseSha();
  const cached = movesByBase.get(base);
  if (cached) return cached;
  const moves = sharedMoves(base);
  movesByBase.set(base, moves);
  return moves;
}

function isVerifiedMove(member: string, base: ReadonlySet<string>) {
  return verifiedMoves().some(([to, from]) => member.includes(to) && base.has(member.split(to).join(from)));
}

function headSource(file: string) {
  return readFileSync(join(REPO_ROOT, CONVENTIONS, file), "utf8");
}

export function membershipAdditions(head: readonly string[], base: readonly string[]): string[] {
  const baseMembers = new Set(base);
  return head.filter((member) => !baseMembers.has(member) && !isVerifiedMove(member, baseMembers));
}

export function registrySourceAdditions(
  file: string,
  registry: Registry,
  source: string,
  baseSource: string | undefined,
): string[] {
  const head = registryMembers(`${CONVENTIONS}/${file}`, source, registry.name, registry);
  if (!head)
    throw new Error(
      `${file}#${registry.name} is configured as an exception registry but no longer exists; ` +
        "configure a moved registry at its new place with its base location",
    );
  const basePath = `${CONVENTIONS}/${registry.base?.file ?? file}`;
  const base = baseSource
    ? (registryMembers(basePath, baseSource, registry.base?.name ?? registry.name, registry) ?? [])
    : [];
  return membershipAdditions(head, base).map((member) => `${file}#${registry.name}: ${member}`);
}

function registryAdditions(file: string): string[] {
  const registriesOfFile = REGISTRY_FILES[file];
  if (!registriesOfFile) throw new Error(`${file} has no exception registries configured in exception-membership.ts`);
  const source = headSource(file);
  return registriesOfFile.flatMap((registry) =>
    registrySourceAdditions(file, registry, source, readBaseSource(`${CONVENTIONS}/${registry.base?.file ?? file}`)),
  );
}

export function unreviewedExceptionAdditions(file: string): string[] {
  return registryAdditions(file).filter((addition) => !(addition in REVIEWED_EXCEPTION_ALLOWLIST));
}

export function staleReviewedAdditions(): string[] {
  const additions = new Set(Object.keys(REGISTRY_FILES).flatMap(registryAdditions));
  return Object.keys(REVIEWED_EXCEPTION_ALLOWLIST).filter((addition) => !additions.has(addition));
}

export function unclassifiedRegistryConstants(): string[] {
  const configured = new Set([
    ...Object.entries(REGISTRY_FILES).flatMap(([file, list]) => list.map(({ name }) => `${file}#${name}`)),
    ...Object.keys(RULE_PARAMETER_CONSTANTS),
  ]);
  return readdirSync(join(REPO_ROOT, CONVENTIONS))
    .filter((file) => /\.tsx?$/.test(file))
    .flatMap((file) => exceptionNamedConstants(file, headSource(file)).map((name) => `${file}#${name}`))
    .filter((constant) => !configured.has(constant));
}

export function staleRuleParameterConstants(): string[] {
  return Object.keys(RULE_PARAMETER_CONSTANTS).filter((constant) => {
    const [file, name] = constant.split("#");
    try {
      return !exceptionNamedConstants(file, headSource(file)).includes(name);
    } catch {
      return true;
    }
  });
}

/** The files for which a list of open places names more than on the commit this change started from. */
export function longerPlaceLists(): string[] {
  return readdirSync(join(REPO_ROOT, OPEN_PLACES_FOLDER)).flatMap((name) => {
    const path = `${OPEN_PLACES_FOLDER}/${name}`;
    const list = readFileSync(join(REPO_ROOT, path), "utf8");
    return risenPlaces(name, list, readMergeBaseSource(path), (file) => existsSync(join(REPO_ROOT, file)));
  });
}

/** An addition names the item that takes it out again, the question that is still open, or the reason why it stays. */
const FOLLOW_UP = /^(?:I\d+ \(C\d{2}\)|unresolved C\d{2}: .+|justified: .+)$/;

export function reviewedAdditionsWithoutFollowUp(): string[] {
  return Object.entries(REVIEWED_EXCEPTION_ALLOWLIST)
    .filter(([, followUp]) => !FOLLOW_UP.test(followUp))
    .map(([addition]) => addition);
}
