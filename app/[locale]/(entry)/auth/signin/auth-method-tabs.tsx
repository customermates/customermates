"use client";

import type { ReactNode } from "react";
import type { AuthMethod, AuthMethodState } from "./auth-method-state";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { availableAuthMethods } from "./auth-method-state";
import SignInProviderButton from "./sign-in-provider-button";

import { FormInput } from "@/components/forms/form-input";
import { EmailSentNotice } from "@/components/shared/email-sent-notice";
import { Button } from "@/components/ui/button";
import { lateFocus } from "@/components/ui/late-focus";
import { SegmentedControl, SegmentedControlPanel } from "@/components/ui/segmented-control";
import { runUserAction } from "@/core/errors/report-application-error";
import { cn } from "@/core/utils/cn";

type SocialProviders = { google: boolean; microsoft: boolean };

type TabsProps = {
  state: AuthMethodState;
  socialProviders: SocialProviders;
  sendsEmail?: boolean;
  isLoading: boolean;
  providerLabel: (provider: string) => string;
  password: ReactNode;
  onContinueWithProvider: (provider: "google" | "microsoft") => Promise<void>;
};

function hasSingleSignOn(socialProviders: SocialProviders): boolean {
  return socialProviders.google || socialProviders.microsoft;
}

function singleProviderName({ google, microsoft }: SocialProviders): string | null {
  if (google === microsoft) return null;
  return google ? "Google" : "Microsoft";
}

function activeAuthMethod(state: AuthMethodState, methods: AuthMethod[]): AuthMethod {
  return methods.includes(state.method) ? state.method : "password";
}

export const AuthMethodTabs = observer(
  ({
    state,
    socialProviders,
    sendsEmail = true,
    isLoading,
    providerLabel,
    password,
    onContinueWithProvider,
  }: TabsProps) => {
    const t = useTranslations();
    const hasSso = hasSingleSignOn(socialProviders);
    const methods = availableAuthMethods(hasSso, sendsEmail);
    const active = activeAuthMethod(state, methods);
    const labels: Record<AuthMethod, string> = {
      password: t("AuthMethods.tabs.password"),
      sso: singleProviderName(socialProviders) ?? t("AuthMethods.tabs.sso"),
      magicLink: t("AuthMethods.tabs.magicLink"),
    };

    useEffect(() => {
      state.restoreMethod(availableAuthMethods(hasSso, sendsEmail));
    }, [state, hasSso, sendsEmail]);

    return (
      <SegmentedControl
        idPrefix="auth-method"
        items={methods.map((method) => ({
          value: method,
          label: (
            <span className="max-sm:inline-block max-sm:py-1 max-sm:leading-tight max-sm:whitespace-normal">
              {labels[method]}
            </span>
          ),
        }))}
        label={t("AuthMethods.tabsLabel")}
        listClassName={cn(
          "auto-cols-auto max-sm:h-auto max-sm:min-h-8 max-sm:[&>*]:min-w-min max-sm:[&>*]:px-1",
          methods.length === 1 && "hidden",
        )}
        value={active}
        onValueChange={state.setMethod}
      >
        <SegmentedControlPanel className="flex flex-col gap-4 pt-1" value="password">
          {password}
        </SegmentedControlPanel>

        {methods.includes("sso") ? (
          <SegmentedControlPanel className="flex flex-col items-center gap-4 pt-1" value="sso">
            {socialProviders.google ? (
              <SignInProviderButton
                isLoading={isLoading}
                label={providerLabel("Google")}
                providerId="google"
                onClick={() => runUserAction(() => onContinueWithProvider("google"))}
              />
            ) : null}

            {socialProviders.microsoft ? (
              <SignInProviderButton
                isLoading={isLoading}
                label={providerLabel("Microsoft")}
                providerId="microsoft"
                onClick={() => runUserAction(() => onContinueWithProvider("microsoft"))}
              />
            ) : null}
          </SegmentedControlPanel>
        ) : null}

        {methods.includes("magicLink") ? (
          <SegmentedControlPanel className="flex flex-col gap-4 pt-1" value="magicLink">
            {state.magicLinkSentTo ? (
              <EmailSentNotice
                body={t("AuthMethods.magicLink.sentBody", { email: state.magicLinkSentTo })}
                title={t("AuthMethods.magicLink.sentTitle")}
              />
            ) : (
              <>
                <FormInput required id="email" type="email" />

                <p className="text-x-xs text-subdued">{t("AuthMethods.magicLink.hint")}</p>
              </>
            )}
          </SegmentedControlPanel>
        ) : null}
      </SegmentedControl>
    );
  },
);

type ActionsProps = {
  state: AuthMethodState;
  socialProviders: SocialProviders;
  sendsEmail?: boolean;
  isLoading: boolean;
  passwordCta: string;
  magicLinkCta: string;
  onMagicLinkInstead?: () => Promise<void>;
  onResendMagicLink: () => Promise<void>;
};

function useSecondsUntil(timestamp: number): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setNow(Date.now());
    if (timestamp <= Date.now()) return;
    const timer = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= timestamp) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [timestamp]);

  return Math.max(0, Math.ceil((timestamp - now) / 1000));
}

export const AuthMethodActions = observer(
  ({
    state,
    socialProviders,
    sendsEmail = true,
    isLoading,
    passwordCta,
    magicLinkCta,
    onMagicLinkInstead,
    onResendMagicLink,
  }: ActionsProps) => {
    const t = useTranslations();
    const active = activeAuthMethod(state, availableAuthMethods(hasSingleSignOn(socialProviders), sendsEmail));
    const secondsLeft = useSecondsUntil(state.resendAvailableAt);

    const sendLinkInstead = async (form: HTMLFormElement | null) => {
      const moveFocus = lateFocus();
      try {
        await onMagicLinkInstead?.();
      } finally {
        moveFocus(
          () =>
            form?.querySelector<HTMLElement>('[aria-invalid="true"]') ??
            form?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]'),
        );
      }
    };

    if (active === "sso") return null;

    if (active === "password") {
      return (
        <div className="flex w-full flex-col gap-2">
          <Button className="w-full" disabled={isLoading} type="submit">
            {passwordCta}
          </Button>

          {onMagicLinkInstead ? (
            <Button
              className="w-full"
              disabled={isLoading}
              id="sign-in-link-instead"
              type="button"
              variant="secondary"
              onClick={({ currentTarget }) => runUserAction(() => sendLinkInstead(currentTarget.form))}
            >
              {magicLinkCta}
            </Button>
          ) : null}
        </div>
      );
    }

    if (!state.magicLinkSentTo) {
      return (
        <Button className="w-full" disabled={isLoading} type="submit">
          {magicLinkCta}
        </Button>
      );
    }

    return (
      <div className="flex w-full flex-col gap-2">
        <Button
          className="w-full"
          disabled={isLoading || secondsLeft > 0}
          type="button"
          variant="secondary"
          onClick={() => runUserAction(onResendMagicLink)}
        >
          {secondsLeft > 0
            ? t("AuthMethods.magicLink.resendIn", { seconds: secondsLeft })
            : t("AuthMethods.magicLink.resend")}
        </Button>

        <Button className="w-full" disabled={isLoading} type="button" variant="ghost" onClick={state.clearMagicLink}>
          {t("AuthMethods.magicLink.useAnotherEmail")}
        </Button>
      </div>
    );
  },
);
