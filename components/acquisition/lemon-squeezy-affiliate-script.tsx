"use client";

import { useEffect } from "react";

import { loadLemonSqueezyAffiliateOnReferral } from "./lemon-squeezy-affiliate";

export function LemonSqueezyAffiliateScript() {
  useEffect(() => {
    loadLemonSqueezyAffiliateOnReferral(window, document);
  }, []);

  return null;
}
