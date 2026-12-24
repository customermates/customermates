import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/[locale]/(entry)/auth/signin/actions", () => ({ resolveSignInEntryAction: vi.fn() }));
vi.mock("@/app/[locale]/(public)/auth/actions", () => ({
  continueWithGoogleAction: vi.fn(),
  continueWithMicrosoftAction: vi.fn(),
  requestMagicLinkAction: vi.fn(),
  signInWithEmailAction: vi.fn(),
  signUpWithEmailAction: vi.fn(),
}));

import { EntryStore } from "../entry.store";

describe("EntryStore", () => {
  it("starts with the mode and the language of the page", () => {
    const store = new EntryStore("cloud", "de");

    expect(store.appMode).toBe("cloud");
    expect(store.localeStore.locale).toBe("de");
  });

  it.each(["signInStore", "signUpStore"] as const)("keeps the form of %s usable without anyone signed in", (form) => {
    const { canAccess, isReadOnly, isDisabled } = new EntryStore("cloud", "en")[form];

    expect({ canAccess, isReadOnly, isDisabled }).toEqual({ canAccess: true, isReadOnly: false, isDisabled: false });
  });

  it("gives its own stores the words of the page", () => {
    const store = new EntryStore("cloud", "en");
    store.localeStore.setTranslation((key) => `words for ${key}`);

    expect(store.asRootStore.localeStore.getTranslation("SignInForm.title")).toBe("words for SignInForm.title");
    expect(store.signInStore.rootStore.localeStore).toBe(store.localeStore);
  });
});
