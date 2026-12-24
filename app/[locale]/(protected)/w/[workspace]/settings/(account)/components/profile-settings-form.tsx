"use client";

import type { UserDetails } from "@/features/user/get/get-user-details.interactor";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { useTheme } from "next-themes";
import { Locale, Theme } from "@/generated/prisma";

import { UserDetailsAvatar } from "./user-details-avatar";
import { VerifyEmailAction } from "./verify-email-action";

import { AppForm } from "@/components/forms/form-context";
import { FormInput } from "@/components/forms/form-input";
import { FormSelect } from "@/components/forms/form-select";
import { UnsavedChangesBar } from "@/components/forms/unsaved-changes-bar";
import { SettingsPanel, SettingsPanelField } from "@/components/shared/settings-panel";
import { useRootStore } from "@/core/stores/root-store.provider";
import { useSetTopBarActions } from "@/app/components/topbar-actions-context";
import { usePathname } from "@/i18n/navigation";
import { DISPLAY_LANGUAGE_VALUES, FORMATTING_LOCALE_VALUES } from "@/i18n/user-locale";
import { browserAppLocale } from "@/i18n/locale-preference";
import { ownLanguageNameFor } from "@/i18n/locale-registry";
import { serverRenderedClient } from "@/core/utils/server-rendered-client";
import { useClientReady } from "@/core/utils/use-client-ready";

type Props = {
  codeInServerLog: boolean;
  userDetails: UserDetails;
  emailVerified: boolean;
};

function detectBrowserUiLocale() {
  const languages = navigator.languages?.length ? navigator.languages : [navigator.language];
  return browserAppLocale(languages);
}

function resolveFormattingLanguageName(): string {
  const resolvedLocale = new Intl.DateTimeFormat().resolvedOptions().locale;

  return ownLanguageNameFor(resolvedLocale.split("-")[0]);
}

const ProfileSettingsFormContent = observer(({ codeInServerLog, userDetails, emailVerified }: Props) => {
  const t = useTranslations();
  const pathname = usePathname();
  const { setTheme, systemTheme } = useTheme();
  const clientReady = useClientReady();
  const { profileSettingsStore: store, userStore } = useRootStore();
  const { savedState } = store;

  const topBarActions = useMemo(
    () => (emailVerified ? null : <VerifyEmailAction codeInServerLog={codeInServerLog} email={userDetails.email} />),
    [codeInServerLog, emailVerified, userDetails.email],
  );
  useSetTopBarActions(topBarActions);

  useState(() =>
    store.onInitOrRefresh({
      firstName: userDetails.firstName,
      lastName: userDetails.lastName,
      avatarUrl: userDetails.avatarUrl ?? "",
      theme: userDetails.theme,
      displayLanguage: userDetails.displayLanguage,
      formattingLocale: userDetails.formattingLocale,
    }),
  );

  useEffect(() => {
    store.onInitOrRefresh({
      firstName: userDetails.firstName,
      lastName: userDetails.lastName,
      avatarUrl: userDetails.avatarUrl ?? "",
      theme: userDetails.theme,
      displayLanguage: userDetails.displayLanguage,
      formattingLocale: userDetails.formattingLocale,
    });
  }, [store, userDetails]);

  const systemThemeLabel =
    clientReady && systemTheme
      ? `${t("Common.themes.system")} (${t(`Common.themes.${systemTheme}`)})`
      : t("Common.themes.system");

  const systemDisplayLanguageLabel = clientReady
    ? `${t("Common.locales.system")} (${t(`Common.locales.${detectBrowserUiLocale()}`)})`
    : t("Common.locales.system");

  const systemFormattingLocaleLabel = clientReady
    ? `${t("Common.locales.system")} (${resolveFormattingLanguageName()})`
    : t("Common.locales.system");

  const themeItems = [Theme.system, Theme.dark, Theme.light].map((key) => ({
    value: key,
    label: key === Theme.system ? systemThemeLabel : t(`Common.themes.${key}`),
  }));

  const displayLanguageItems = DISPLAY_LANGUAGE_VALUES.map((key) => ({
    value: key,
    label: key === Locale.system ? systemDisplayLanguageLabel : t(`Common.locales.${key}`),
  }));

  const formattingLocaleItems = FORMATTING_LOCALE_VALUES.map((key) => ({
    value: key,
    label: key === Locale.system ? systemFormattingLocaleLabel : t(`Common.locales.${key}`),
  }));

  return (
    <AppForm
      store={store}
      onSubmit={(event) => {
        const previousDisplayLanguage = store.savedState.displayLanguage;
        return store.onSubmit(event).then(() => {
          if (store.error) return;
          setTheme(store.form.theme ?? Theme.system);
          const locale = store.form.displayLanguage;
          if (locale && locale !== previousDisplayLanguage) userStore.applyDisplayLanguage(locale, pathname);
        });
      }}
    >
      <SettingsPanel
        description={t("UserSettingsForm.profile.description")}
        id="settings-profile-details"
        title={t("UserSettingsForm.profile.title")}
      >
        <SettingsPanelField>
          <UserDetailsAvatar
            avatarUrl={savedState.avatarUrl ?? userDetails.avatarUrl ?? undefined}
            email={userStore.user?.email ?? userDetails.email}
            emailVerified={emailVerified}
            firstName={savedState.firstName || userDetails.firstName}
            lastName={savedState.lastName || userDetails.lastName}
            roleIsSystemRole={userStore.user?.role?.isSystemRole ?? userDetails.roleIsSystemRole}
            roleName={userStore.user?.role?.name ?? userDetails.roleName ?? ""}
            status={userStore.user?.status ?? userDetails.status}
          />
        </SettingsPanelField>

        <SettingsPanelField className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormInput required id="firstName" inputId="settings-profile-first-name" />

          <FormInput required id="lastName" inputId="settings-profile-last-name" />
        </SettingsPanelField>

        <SettingsPanelField>
          <FormInput id="avatarUrl" inputId="settings-profile-avatar-url" />
        </SettingsPanelField>
      </SettingsPanel>

      <SettingsPanel
        description={t("UserSettingsForm.preferences.description")}
        id="settings-profile-preferences"
        title={t("UserSettingsForm.preferences.title")}
      >
        <SettingsPanelField>
          <FormSelect
            required
            description={t("UserSettingsForm.displayLanguageHint")}
            id="displayLanguage"
            inputId="settings-profile-display-language"
            items={displayLanguageItems}
            label={t("Common.inputs.displayLanguage")}
          />
        </SettingsPanelField>

        <SettingsPanelField>
          <FormSelect
            required
            description={t("UserSettingsForm.formattingLocaleHint")}
            id="formattingLocale"
            inputId="settings-profile-formatting-locale"
            items={formattingLocaleItems}
            label={t("Common.inputs.formattingLocale")}
          />
        </SettingsPanelField>

        <SettingsPanelField>
          <FormSelect
            required
            id="theme"
            inputId="settings-profile-theme"
            items={themeItems}
            label={t("Common.inputs.theme")}
          />
        </SettingsPanelField>
      </SettingsPanel>

      <UnsavedChangesBar anchorScope="settings-profile" placement="sticky" store={store} />
    </AppForm>
  );
});

export const ProfileSettingsForm = serverRenderedClient(ProfileSettingsFormContent);
