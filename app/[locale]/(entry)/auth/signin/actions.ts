"use server";

import type { SignInEntry } from "./sign-in-entry";

import { resolveSignInEntry, searchParamsOf } from "./sign-in-entry";

import { getAuthService } from "@/core/di";
import { enabledSocialProviders } from "@/features/auth/better-auth";

const MAX_SEARCH_LENGTH = 8192;

export async function resolveSignInEntryAction(search: string): Promise<SignInEntry> {
  const entry = await resolveSignInEntry(
    searchParamsOf(typeof search === "string" ? search.slice(0, MAX_SEARCH_LENGTH) : ""),
  );
  return {
    ...entry,
    sendsEmail: !getAuthService().writesCodesToTheLog(),
    socialProviders: { ...enabledSocialProviders },
  };
}
