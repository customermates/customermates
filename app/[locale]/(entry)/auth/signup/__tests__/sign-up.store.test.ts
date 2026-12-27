import type { RootStore } from "@/core/stores/root.store";

import { beforeEach, describe, expect, it, vi } from "vitest";
import { redirect } from "next/navigation";

const authActions = vi.hoisted(() => ({
  signUpWithEmailAction: vi.fn(),
  continueWithGoogleAction: vi.fn(),
  continueWithMicrosoftAction: vi.fn(),
  requestMagicLinkAction: vi.fn(),
}));
const toastZodErrorTree = vi.hoisted(() => vi.fn());

vi.mock("@/app/[locale]/(public)/auth/actions", () => authActions);
vi.mock("@/core/utils/toast-zod-error-tree", () => ({ toastZodErrorTree }));

import { SignUpStore } from "../sign-up.store";

const assign = vi.fn();
const rootStore = {} as RootStore;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("window", { location: { assign } });
});

describe("SignUpStore social continuation", () => {
  it("uses refreshed and cleared form intent for both provider callbacks", async () => {
    authActions.continueWithMicrosoftAction.mockResolvedValue({ ok: true, data: null });
    const store = new SignUpStore(rootStore);
    store.onInitOrRefresh({ onboardingIntent: "invite-a" });
    store.onInitOrRefresh({ onboardingIntent: "invite-b" });
    await store.continueWithProvider("microsoft");
    expect(authActions.continueWithMicrosoftAction).toHaveBeenLastCalledWith(
      "/auth/invitation?intent=invite-b",
      "/auth/signup?intent=invite-b",
    );

    store.onInitOrRefresh({ onboardingIntent: undefined });
    await store.continueWithProvider("microsoft");
    expect(authActions.continueWithMicrosoftAction).toHaveBeenLastCalledWith("/onboarding", "/auth/signup");
  });

  it("refreshes, resets and clears intent within the submitted form snapshot", async () => {
    authActions.signUpWithEmailAction.mockResolvedValue({ ok: true, data: null });
    const store = new SignUpStore(rootStore);
    store.onInitOrRefresh({ onboardingIntent: "invite-a" });
    store.onChange("email", "invited@example.com");
    store.onInitOrRefresh({ onboardingIntent: "invite-b" });
    store.onChange("onboardingIntent", "unsaved-intent");
    store.resetForm();

    await store.onSubmit();

    expect(authActions.signUpWithEmailAction).toHaveBeenLastCalledWith(
      expect.objectContaining({ email: "invited@example.com", onboardingIntent: "invite-b" }),
    );
    store.onInitOrRefresh({ onboardingIntent: undefined });
    await store.onSubmit();

    expect(authActions.signUpWithEmailAction).toHaveBeenLastCalledWith(
      expect.objectContaining({ email: "invited@example.com", onboardingIntent: undefined }),
    );
    expect(store.savedState.onboardingIntent).toBeUndefined();
  });

  it("submits email signup with the active invitation intent", async () => {
    authActions.signUpWithEmailAction.mockResolvedValue({ ok: true, data: null });
    const store = new SignUpStore(rootStore);
    store.onInitOrRefresh({ onboardingIntent: "signed.intent" });

    await store.onSubmit();

    expect(authActions.signUpWithEmailAction).toHaveBeenCalledWith(
      expect.objectContaining({ email: "", onboardingIntent: "signed.intent" }),
    );
  });

  it("keeps the invitation in provider success and error callbacks", async () => {
    authActions.continueWithGoogleAction.mockResolvedValue({
      ok: true,
      data: null,
    });
    const store = new SignUpStore(rootStore);
    store.onInitOrRefresh({ onboardingIntent: "signed.intent" });

    await store.continueWithProvider("google");

    expect(authActions.continueWithGoogleAction).toHaveBeenCalledWith(
      "/auth/invitation?intent=signed.intent",
      "/auth/signup?intent=signed.intent",
    );
  });

  it("keeps the way back in every kind of sign-up, and lets an invitation go first", async () => {
    const wayBack = "/api/auth/mcp/authorize?client_id=abc";
    authActions.continueWithGoogleAction.mockResolvedValue({ ok: true, data: null });
    authActions.requestMagicLinkAction.mockResolvedValue({ ok: true, data: { email: "new@example.com" } });
    authActions.signUpWithEmailAction.mockResolvedValue({ ok: true, data: null });
    const store = new SignUpStore(rootStore);
    store.onInitOrRefresh({ callbackURL: wayBack, onboardingIntent: undefined });

    await store.onSubmit();
    await store.requestMagicLink();
    await store.continueWithProvider("google");

    expect(authActions.signUpWithEmailAction).toHaveBeenCalledWith(expect.objectContaining({ callbackURL: wayBack }));
    expect(authActions.requestMagicLinkAction).toHaveBeenCalledWith({ email: "", callbackURL: wayBack });
    expect(authActions.continueWithGoogleAction).toHaveBeenCalledWith(
      wayBack,
      `/auth/signup?callbackURL=${encodeURIComponent(wayBack)}`,
    );

    const long = `${wayBack}&state=${"%2F".repeat(500)}`;
    store.onInitOrRefresh({ callbackURL: long });
    await store.continueWithProvider("google");
    expect(authActions.continueWithGoogleAction).toHaveBeenLastCalledWith(long, "/auth/signup");

    store.onInitOrRefresh({ onboardingIntent: "signed.intent" });
    expect(store.destination).toBe("/auth/invitation?intent=signed.intent");
  });

  it("keeps both providers locked while Next handles the server redirect", async () => {
    let signal: unknown;
    try {
      redirect("https://accounts.google.test/authorize");
    } catch (error) {
      signal = error;
    }
    authActions.continueWithGoogleAction.mockRejectedValue(signal);
    const store = new SignUpStore(rootStore);

    await store.continueWithProvider("google");
    await store.continueWithProvider("google");

    expect(authActions.continueWithGoogleAction).toHaveBeenCalledExactlyOnceWith("/onboarding", "/auth/signup");
    expect(assign).not.toHaveBeenCalled();
    expect(store.isLoading).toBe(true);
  });

  it("releases the provider lock after a validation failure", async () => {
    const error = { errors: ["Social sign-up unavailable"] };
    authActions.continueWithMicrosoftAction.mockResolvedValue({ ok: false, error });
    const store = new SignUpStore(rootStore);

    await store.continueWithProvider("microsoft");

    expect(toastZodErrorTree).toHaveBeenCalledExactlyOnceWith(error);
    expect(assign).not.toHaveBeenCalled();
    expect(store.isLoading).toBe(false);
  });
});

describe("SignUpStore password sign-up", () => {
  it("stays busy while the page for the code opens", async () => {
    authActions.signUpWithEmailAction.mockImplementation(() => Promise.resolve().then(() => redirect("/en/next")));
    const store = new SignUpStore(rootStore);

    await store.onSubmit();

    expect(store.isLoading).toBe(true);
  });

  it("takes another try after a mistake", async () => {
    const error = { errors: [], properties: { email: { errors: ["Invalid email"] } } };
    authActions.signUpWithEmailAction.mockResolvedValue({ ok: false, error });
    const store = new SignUpStore(rootStore);

    await store.onSubmit();

    expect(store.error).toEqual(error);
    expect(store.isLoading).toBe(false);
  });

  it("takes another try after the line broke off, and says so", async () => {
    const lineBroke = new TypeError("Failed to fetch");
    authActions.signUpWithEmailAction.mockRejectedValue(lineBroke);
    const store = new SignUpStore(rootStore);

    await expect(store.onSubmit()).rejects.toBe(lineBroke);

    expect(store.isLoading).toBe(false);
  });
});

describe("SignUpStore signup journey", () => {
  const journey = {
    job: "followup" as const,
    landingPath: "/en/consultants",
    referrerHost: null,
    utmSource: null,
    utmMedium: null,
    utmCampaign: null,
    template: null,
  };

  it("hands the chosen template to email and social signup with the journey", async () => {
    authActions.signUpWithEmailAction.mockResolvedValue({ ok: true, data: null });
    authActions.continueWithGoogleAction.mockResolvedValue({ ok: true, data: null });
    const withTemplate = { ...journey, template: "client-tracker" as const };
    const store = new SignUpStore(rootStore);
    store.onInitOrRefresh({ onboardingIntent: undefined });
    store.setSignupJourney(withTemplate);

    await store.onSubmit();
    await store.continueWithProvider("google");

    expect(authActions.signUpWithEmailAction).toHaveBeenLastCalledWith(expect.any(Object), withTemplate);
    expect(authActions.continueWithGoogleAction).toHaveBeenLastCalledWith("/onboarding", "/auth/signup", withTemplate);
  });

  it.each(["/en/auth/signup", "/de/auth/verify-email", "/auth/signup?template=client-tracker"])(
    "keeps the way a visitor came when the page is read again on the way back (%s)",
    async (lastPage) => {
      authActions.signUpWithEmailAction.mockResolvedValue({ ok: true, data: null });
      const campaign = { source: "newsletter", medium: null, campaign: null, content: null, term: null };
      const noted = { ...journey, lastPage: "/en/consultants", campaign };
      const store = new SignUpStore(rootStore);
      store.onInitOrRefresh({ onboardingIntent: undefined });
      store.setSignupJourney(noted);

      store.setSignupJourney({ ...journey, landingPath: "/en/auth/signup", lastPage, campaign: null });
      await store.onSubmit();

      expect(authActions.signUpWithEmailAction).toHaveBeenLastCalledWith(expect.any(Object), noted);
    },
  );

  it("notes the way of a visitor who comes back from another page, and none for an invitation", () => {
    const store = new SignUpStore(rootStore);
    const again = { ...journey, lastPage: "/en/pricing" };
    store.setSignupJourney({ ...journey, lastPage: "/en/consultants" });

    store.setSignupJourney(again);
    expect(store.signupJourney).toEqual(again);

    store.setSignupJourney(null);
    expect(store.signupJourney).toBeNull();
  });

  it("notes the sign-up page itself when nothing is known yet", () => {
    const store = new SignUpStore(rootStore);
    const direct = { ...journey, lastPage: "/en/auth/signup" };

    store.setSignupJourney(direct);

    expect(store.signupJourney).toEqual(direct);
  });

  it("hands the job and landing page to email and social signup", async () => {
    authActions.signUpWithEmailAction.mockResolvedValue({ ok: true, data: null });
    authActions.continueWithGoogleAction.mockResolvedValue({ ok: true, data: null });
    const store = new SignUpStore(rootStore);
    store.onInitOrRefresh({ onboardingIntent: undefined });
    store.setSignupJourney(journey);

    await store.onSubmit();
    await store.continueWithProvider("google");

    expect(authActions.signUpWithEmailAction).toHaveBeenLastCalledWith(expect.any(Object), journey);
    expect(authActions.continueWithGoogleAction).toHaveBeenLastCalledWith("/onboarding", "/auth/signup", journey);
  });

  it("sends a sign-up link that lands on onboarding and carries the journey", async () => {
    authActions.requestMagicLinkAction.mockResolvedValue({ ok: true, data: { email: "new@example.com" } });
    const store = new SignUpStore(rootStore);
    store.onInitOrRefresh({ onboardingIntent: undefined });
    store.setSignupJourney(journey);
    store.onChange("email", "new@example.com");
    store.methods.setMethod("magicLink");

    await store.onSubmit();

    expect(authActions.requestMagicLinkAction).toHaveBeenCalledExactlyOnceWith(
      { email: "new@example.com", callbackURL: "/onboarding" },
      journey,
    );
    expect(authActions.signUpWithEmailAction).not.toHaveBeenCalled();
    expect(store.methods.magicLinkSentTo).toBe("new@example.com");
  });

  it("sends an invited visitor's sign-up link back to the invitation", async () => {
    authActions.requestMagicLinkAction.mockResolvedValue({ ok: true, data: { email: "invited@example.com" } });
    const store = new SignUpStore(rootStore);
    store.onInitOrRefresh({ onboardingIntent: "invite-a" });
    store.setSignupJourney(journey);
    store.onChange("email", "invited@example.com");

    await store.requestMagicLink();

    expect(authActions.requestMagicLinkAction).toHaveBeenCalledExactlyOnceWith({
      email: "invited@example.com",
      callbackURL: "/auth/invitation?intent=invite-a",
    });
  });

  it("keeps an invitation signup free of the journey", async () => {
    authActions.continueWithGoogleAction.mockResolvedValue({ ok: true, data: null });
    const store = new SignUpStore(rootStore);
    store.onInitOrRefresh({ onboardingIntent: "invite-a" });
    store.setSignupJourney(journey);

    await store.continueWithProvider("google");

    expect(authActions.continueWithGoogleAction).toHaveBeenLastCalledWith(
      "/auth/invitation?intent=invite-a",
      "/auth/signup?intent=invite-a",
    );
  });
});
