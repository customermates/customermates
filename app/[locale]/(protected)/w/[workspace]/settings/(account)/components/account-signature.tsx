"use client";

import type { ConnectedAccountDto } from "@/ee/messaging/messaging.schema";
import type { AccountSignatureStore } from "./account-signature.store";
import type { EmailMarkdownEditorHandle } from "@/components/editor/email-markdown-editor";

import { useLayoutEffect, useRef } from "react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { EmailMarkdownEditor } from "@/components/editor/email-markdown-editor";
import { fieldDescribedBy } from "@/components/forms/field-ids";
import { AppForm } from "@/components/forms/form-context";
import { FormFieldNotes } from "@/components/forms/form-field-notes";
import { FormInput } from "@/components/forms/form-input";
import { FormLabel } from "@/components/forms/form-label";
import { FormNumberInput } from "@/components/forms/form-number-input";
import { FormSelect } from "@/components/forms/form-select";
import { FormSwitch } from "@/components/forms/form-switch";
import { EmailFrame } from "@/features/messaging/email-frame";
import { composeEmailBodies } from "@/ee/messaging/outbound/email-signature";
import { EmailFontFamily, EmailLinkStyle, EmailSettingsSchema, SignatureTemplate } from "@/ee/messaging/email-settings";

import { EmailLinkColorField } from "./email-link-color-field";
import { SignatureTemplatePicker } from "./signature-template-picker";
import { SignatureLayoutOptions } from "./signature-layout-options";

type Props = { account: ConnectedAccountDto; store: AccountSignatureStore };

export const ACCOUNT_EMAIL_FORM_ID = "connected-account-email-form";

export const AccountSignature = observer(({ account, store }: Props) => {
  const t = useTranslations();
  const signatureEditorRef = useRef<EmailMarkdownEditorHandle>(null);
  useLayoutEffect(() => {
    if (store.accountId !== account.id) store.hydrate(account);
  }, [account, store]);
  const { form, isDisabled } = store;
  const settings = form.settings;
  const previewMarkdown = `${t("ConnectedAccountsCard.emailPreviewSample")}\n\n[${t("ConnectedAccountsCard.emailPreviewLink")}](https://example.com)`;
  const parsedSettings = EmailSettingsSchema.safeParse(settings);
  const previewSettings = parsedSettings.success ? parsedSettings.data : store.savedState.settings;
  const html = composeEmailBodies(previewMarkdown, form.signature, previewSettings, "markdown").html;
  const showLogo = settings.signature.template !== SignatureTemplate.plain;
  const signatureError = store.getError("signature")?.join(" ");
  const signatureHint = t("ConnectedAccountsCard.emailSignatureHint");

  return (
    <AppForm id={ACCOUNT_EMAIL_FORM_ID} store={store}>
      <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(17rem,0.9fr)]">
        <fieldset className="flex min-w-0 flex-col gap-6" disabled={store.isReadOnly}>
          <section aria-labelledby="email-appearance-heading" className="flex flex-col gap-3">
            <div>
              <h3 className="text-sm font-medium" id="email-appearance-heading">
                {t("ConnectedAccountsCard.emailAppearanceTitle")}
              </h3>

              <p className="text-muted-foreground text-xs">{t("ConnectedAccountsCard.emailAppearanceDescription")}</p>
            </div>

            <FormSelect
              id="settings.appearance.fontFamily"
              items={[
                {
                  value: EmailFontFamily.sansSerif,
                  label: t("ConnectedAccountsCard.emailFontFamilies.sansSerif"),
                },
                {
                  value: EmailFontFamily.serif,
                  label: t("ConnectedAccountsCard.emailFontFamilies.serif"),
                },
                {
                  value: EmailFontFamily.monospace,
                  label: t("ConnectedAccountsCard.emailFontFamilies.monospace"),
                },
              ]}
              label={t("ConnectedAccountsCard.emailFontFamily")}
            />

            <FormNumberInput id="settings.appearance.fontSize" label={t("ConnectedAccountsCard.emailFontSize")} />

            <EmailLinkColorField />

            <FormSelect
              id="settings.appearance.linkStyle"
              items={[
                {
                  value: EmailLinkStyle.underlined,
                  label: t("ConnectedAccountsCard.emailLinkStyles.underlined"),
                },
                {
                  value: EmailLinkStyle.plain,
                  label: t("ConnectedAccountsCard.emailLinkStyles.plain"),
                },
              ]}
              label={t("ConnectedAccountsCard.emailLinkStyle")}
            />
          </section>

          <section
            aria-labelledby="email-signature-heading"
            className="border-border flex flex-col gap-3 border-t pt-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-medium" id="email-signature-heading">
                  {t("ConnectedAccountsCard.emailSignatureTitle")}
                </h3>

                <p className="text-muted-foreground text-xs">{t("ConnectedAccountsCard.emailSignatureDescription")}</p>
              </div>

              <FormSwitch
                id="settings.signature.enabled"
                inputId="connected-account-signature"
                label={t("ConnectedAccountsCard.emailSignatureEnabled")}
              />
            </div>

            {settings.signature.enabled && (
              <>
                <SignatureTemplatePicker
                  disabled={isDisabled}
                  value={settings.signature.template}
                  onValueChange={(template) => store.onChange("settings.signature.template", template)}
                />

                {showLogo && (
                  <>
                    <FormInput
                      description={t("ConnectedAccountsCard.emailLogoHint")}
                      id="settings.signature.logoUrl"
                      label={t("ConnectedAccountsCard.emailLogoUrl")}
                      placeholder={t("ConnectedAccountsCard.emailLogoPlaceholder")}
                    />

                    <SignatureLayoutOptions />
                  </>
                )}

                <div className="flex flex-col gap-1.5">
                  <FormLabel htmlFor="signature" onClick={() => signatureEditorRef.current?.focus()}>
                    {t("ConnectedAccountsCard.emailSignatureContent")}
                  </FormLabel>

                  <EmailMarkdownEditor
                    ref={signatureEditorRef}
                    appearance={previewSettings.appearance}
                    ariaDescribedBy={fieldDescribedBy("signature", signatureError, signatureHint)}
                    ariaLabel={t("ConnectedAccountsCard.emailSignatureContent")}
                    className="min-h-32"
                    disabled={isDisabled}
                    id="signature"
                    invalid={Boolean(signatureError)}
                    placeholder={t("ConnectedAccountsCard.emailSignaturePlaceholder")}
                    value={form.signature}
                    onChange={(value) => store.onChange("signature", value)}
                  />

                  <FormFieldNotes domId="signature" error={signatureError} hint={signatureHint} />
                </div>
              </>
            )}
          </section>
        </fieldset>

        <section
          aria-labelledby="email-preview-heading"
          className="border-border flex min-w-0 flex-col gap-1.5 border-t pt-5 lg:sticky lg:top-0 lg:border-t-0 lg:pt-0"
        >
          <div>
            <h3 className="text-sm font-medium" id="email-preview-heading">
              {t("ConnectedAccountsCard.emailPreviewTitle")}
            </h3>

            <p className="text-muted-foreground text-xs">{t("ConnectedAccountsCard.emailPreviewDescription")}</p>
          </div>

          <div className="border-border overflow-hidden rounded-md border">
            <EmailFrame showRemoteImages html={html} />
          </div>
        </section>
      </div>
    </AppForm>
  );
});
