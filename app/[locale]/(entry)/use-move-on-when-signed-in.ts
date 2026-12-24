"use client";

import { useCallback, useEffect, useRef } from "react";

import { isLeavingPage, leavePage } from "@/core/browser/leaving-page";
import { hasSessionHint } from "@/features/auth/session-hint";
import { useTabReturn } from "@/hooks/use-tab-return";

export function useMoveOnWhenSignedIn(form: { readonly destination: string }) {
  const signedInBefore = useRef(false);

  useEffect(() => {
    signedInBefore.current = hasSessionHint(document.cookie);
  }, []);

  const moveOn = useCallback(() => {
    if (signedInBefore.current || !hasSessionHint(document.cookie) || isLeavingPage()) return;
    leavePage(form.destination, { replace: true });
  }, [form]);

  useTabReturn(moveOn);
}
