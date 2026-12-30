import type { FormEvent } from "react";
import type { EmailSignInData } from "@/features/auth/sign-in-with-email.interactor";
import type { RootStore } from "@/core/stores/root.store";
import type { SignInEntry } from "./sign-in-entry";

import { action, makeObservable, observable, runInAction, toJS } from "mobx";
import { isRedirectError } from "next/dist/client/components/redirect-error";

import { resolveSignInEntryAction } from "./actions";
import { AuthMethodState } from "./auth-method-state";

import {
  continueWithGoogleAction,
  continueWithMicrosoftAction,
  requestMagicLinkAction,
  signInWithEmailAction,
} from "@/app/[locale]/(public)/auth/actions";
import { BaseFormStore } from "@/core/base/base-form.store";
import { leavePage } from "@/core/browser/leaving-page";
import { reportApplicationError } from "@/core/errors/report-application-error";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";
import { onboardingIntentFromPath, pathWithOnboardingIntent } from "@/features/company/onboarding-intent-url";

function isOwnAddress(href: string): boolean {
  const { origin } = window.location;
  return URL.canParse(href, origin) && new URL(href, origin).origin === origin;
}

export class SignInStore extends BaseFormStore<EmailSignInData> {
  showPassword = false;
  passwordRefused = false;
  readonly methods = new AuthMethodState();
  entry: SignInEntry | null = null;
  entrySettled = false;
  private entryRequest: Promise<void> = Promise.resolve();

  constructor(rootStore: RootStore) {
    super(rootStore, { email: "", password: "", rememberMe: true, callbackURL: undefined });

    makeObservable(this, {
      showPassword: observable,
      entry: observable.ref,
      entrySettled: observable,
      passwordRefused: observable,

      onSubmit: action,
      requestMagicLink: action,
      requestMagicLinkInstead: action,
      continueWithProvider: action,
      toggleShowPassword: action,
      resolveEntry: action,
    });
  }

  toggleShowPassword = () => {
    this.showPassword = !this.showPassword;
  };

  resolveEntry = (search: string) => {
    this.entry = null;
    this.entrySettled = false;
    this.passwordRefused = false;
    const request = resolveSignInEntryAction(search).then(
      (entry) => {
        if (this.entryRequest !== request) return;
        runInAction(() => {
          this.entry = entry;
          this.form.callbackURL = entry.callbackURL;
          this.entrySettled = true;
        });
      },
      (error: unknown) => {
        if (this.entryRequest !== request || isRedirectError(error)) return;
        runInAction(() => {
          this.entrySettled = true;
        });
        reportApplicationError(error);
      },
    );
    this.entryRequest = request;
  };

  get destination(): string {
    const { callbackURL } = this.form;
    return callbackURL && isOwnAddress(callbackURL) ? callbackURL : "/";
  }

  requestMagicLink = async () => {
    if (this.isLoading) return;

    this.setIsLoading(true);

    try {
      await this.entryRequest;
      if (this.entry?.sendsEmail === false) return;
      const res = await requestMagicLinkAction({ email: this.form.email, callbackURL: this.form.callbackURL });

      if (res.ok) {
        this.setError(undefined);
        this.methods.markMagicLinkSent(res.data.email);
      } else this.setError(res.error);
    } finally {
      this.setIsLoading(false);
    }
  };

  requestMagicLinkInstead = () => {
    this.passwordRefused = false;
    this.methods.setMethod("magicLink");
    return this.requestMagicLink();
  };

  onSubmit = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    if (this.methods.method === "magicLink") return this.requestMagicLink();
    if (this.isLoading) return;

    this.setIsLoading(true);
    let isNavigating = false;

    try {
      await this.entryRequest;
      const res = await signInWithEmailAction(toJS(this.form));

      if (res.ok) {
        leavePage(res.data.url);
        isNavigating = true;
      } else {
        this.setError(res.error);
        runInAction(() => {
          this.passwordRefused = Boolean(res.error.errors.length || this.getError("password")?.length);
        });
      }
    } finally {
      if (!isNavigating) this.setIsLoading(false);
    }
  };

  continueWithProvider = async (provider: "google" | "microsoft") => {
    if (this.isLoading) return;

    this.setIsLoading(true);
    let isNavigating = false;

    try {
      await this.entryRequest;
      const action = provider === "google" ? continueWithGoogleAction : continueWithMicrosoftAction;
      const intent = onboardingIntentFromPath(this.form.callbackURL);
      const errorCallbackURL =
        intent.status === "valid" ? pathWithOnboardingIntent("/auth/signin", intent.intent) : "/auth/signin";
      const res = await action(this.form.callbackURL, errorCallbackURL);

      if (!res.ok) toastZodErrorTree(res.error);
    } catch (error) {
      if (!isRedirectError(error)) throw error;
      isNavigating = true;
    } finally {
      if (!isNavigating) this.setIsLoading(false);
    }
  };
}
