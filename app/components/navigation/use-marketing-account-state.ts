"use client";

import type { AccountState, MarketingAccount, MarketingAccountProfile } from "@/features/auth/account-state";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { readMarketingAccountAction } from "@/app/[locale]/actions";
import { reportApplicationError } from "@/core/errors/report-application-error";
import { clearSessionHintDocumentAttribute, forgetSessionHint, hasSessionHint } from "@/features/auth/session-hint";

export function useMarketingAccountState(
  knownAccount: MarketingAccount | undefined,
  enabled: boolean,
  pathname: string,
) {
  const [resolvedAccountState, setResolvedAccountState] = useState<AccountState>("unauthenticated");
  const [profile, setProfile] = useState<MarketingAccountProfile | null>(null);
  const [settled, setSettled] = useState(false);
  const [returns, setReturns] = useState(0);
  const hinted = useRef(false);
  const known = knownAccount !== undefined;

  useEffect(() => {
    if (!enabled || known) return;
    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      if (hasSessionHint(document.cookie) !== hinted.current) setReturns((count) => count + 1);
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [enabled, known]);

  useEffect(() => {
    if (!enabled || known) return;
    hinted.current = hasSessionHint(document.cookie);
    if (!hinted.current) {
      setResolvedAccountState("unauthenticated");
      setProfile(null);
      setSettled(true);
      return;
    }

    let current = true;
    readMarketingAccountAction().then(
      (account) => {
        if (!current) return;
        setResolvedAccountState(account.state);
        setProfile(account.profile);
        setSettled(true);
      },
      (error: unknown) => {
        if (current) setSettled(true);
        reportApplicationError(error);
      },
    );

    return () => {
      current = false;
    };
  }, [enabled, known, pathname, returns]);

  useLayoutEffect(() => {
    if (settled || known) clearSessionHintDocumentAttribute();
  }, [settled, known]);

  const markSignedOut = useCallback(() => {
    forgetSessionHint();
    setResolvedAccountState("unauthenticated");
    setProfile(null);
  }, []);

  const accountState = knownAccount?.state ?? resolvedAccountState;
  const accountProfile = knownAccount ? knownAccount.profile : profile;

  return { accountState, markSignedOut, profile: accountState === "unauthenticated" ? null : accountProfile };
}
