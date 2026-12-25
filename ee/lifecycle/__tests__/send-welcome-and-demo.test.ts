import { render } from "@react-email/render";
import { describe, it, expect, vi, beforeEach } from "vitest";

import { createMockUser } from "@/tests/helpers/mock-user";

vi.mock("@/core/decorators/system-interactor.decorator", () => ({
  SystemInteractor: (target: unknown) => target,
}));

const recipient = (overrides: Parameters<typeof createMockUser>[0]) =>
  createMockUser({ company: { slug: "bergmann" }, ...overrides });

describe("SendWelcomeAndDemoInteractor (e2e translation + send)", () => {
  let repo: any;
  let emailService: any;

  beforeEach(() => {
    repo = {
      findProspectUsers: vi.fn(),
      claimWelcomeEmailForLoginUnscoped: vi.fn().mockResolvedValue(true),
      releaseWelcomeEmailClaimUnscoped: vi.fn().mockResolvedValue(undefined),
    };
    emailService = { send: vi.fn().mockResolvedValue(true) };
  });

  it.each([
    ["refuses", () => vi.fn().mockResolvedValue(false)],
    ["fails", () => vi.fn().mockRejectedValue(new Error("provider timeout"))],
  ])(
    "releases the claim of every membership when the provider %s, so the next run welcomes the login",
    async (_how, send) => {
      const first = recipient({ id: "m1", email: "multi@example.com", companyId: "company-1" });
      const second = recipient({ id: "m2", email: "multi@example.com", companyId: "company-2" });
      repo.findProspectUsers.mockResolvedValue([first, second]);

      const { SendWelcomeAndDemoInteractor } = await import("../send-welcome-and-demo.interactor");
      await new SendWelcomeAndDemoInteractor(repo, { send: send() } as never).invoke();

      const [claim] = repo.claimWelcomeEmailForLoginUnscoped.mock.calls[0] as [{ sentAt: Date }];
      expect(repo.releaseWelcomeEmailClaimUnscoped).toHaveBeenCalledExactlyOnceWith({
        userIds: ["m1", "m2"],
        sentAt: claim.sentAt,
      });
    },
  );

  it("keeps the claim once the provider took the welcome email", async () => {
    repo.findProspectUsers.mockResolvedValue([recipient({ id: "u9" })]);

    const { SendWelcomeAndDemoInteractor } = await import("../send-welcome-and-demo.interactor");
    await new SendWelcomeAndDemoInteractor(repo, emailService).invoke();

    expect(repo.releaseWelcomeEmailClaimUnscoped).not.toHaveBeenCalled();
  });

  it("sends the welcome with one idempotency key per login, so a retry after a timeout does not mail it twice", async () => {
    repo.findProspectUsers.mockResolvedValue([recipient({ id: "u10", email: "Twice@Example.com" })]);

    const { SendWelcomeAndDemoInteractor } = await import("../send-welcome-and-demo.interactor");
    await new SendWelcomeAndDemoInteractor(repo, emailService).invoke();

    expect(emailService.send.mock.calls[0][0]).toMatchObject({ deduplicationKey: "trial-welcome/twice@example.com" });
  });

  it.each([
    ["de", "/de/w/bergmann/dashboard"],
    ["system", "/en/w/bergmann/dashboard"],
  ])("opens the recipient's workspace in their language (%s)", async (displayLanguage, path) => {
    repo.findProspectUsers.mockResolvedValue([recipient({ displayLanguage: displayLanguage as never })]);

    const { SendWelcomeAndDemoInteractor } = await import("../send-welcome-and-demo.interactor");
    await new SendWelcomeAndDemoInteractor(repo, emailService).invoke();

    const { react } = emailService.send.mock.calls[0][0];
    await expect(render(react)).resolves.toContain(`href="http://localhost:4000${path}"`);
    await expect(render(react, { plainText: true })).resolves.toContain(`http://localhost:4000${path}`);
  });

  it("asks only for the one member when it is told which", async () => {
    repo.findProspectUsers.mockResolvedValue([]);

    const { SendWelcomeAndDemoInteractor } = await import("../send-welcome-and-demo.interactor");
    await new SendWelcomeAndDemoInteractor(repo, emailService).invoke({ userId: "u11" });

    expect(repo.findProspectUsers).toHaveBeenCalledExactlyOnceWith({ userId: "u11" });
  });

  it("loads English translations via getTranslator and sends an email with a real subject", async () => {
    const user = recipient({ id: "u1", displayLanguage: "en" as never });
    repo.findProspectUsers.mockResolvedValue([user]);

    const { SendWelcomeAndDemoInteractor } = await import("../send-welcome-and-demo.interactor");
    const interactor = new SendWelcomeAndDemoInteractor(repo, emailService);

    await interactor.invoke();

    expect(emailService.send).toHaveBeenCalledTimes(1);
    const call = emailService.send.mock.calls[0][0];
    expect(call.to).toBe(user.email);
    expect(typeof call.subject).toBe("string");
    expect(call.subject.length).toBeGreaterThan(0);
    expect(call.subject).not.toContain("TrialWelcome.");
  });

  it("loads German translations when the user's language is 'de'", async () => {
    const user = recipient({ id: "u2", displayLanguage: "de" as never });
    repo.findProspectUsers.mockResolvedValue([user]);

    const { SendWelcomeAndDemoInteractor } = await import("../send-welcome-and-demo.interactor");
    const interactor = new SendWelcomeAndDemoInteractor(repo, emailService);

    await interactor.invoke();

    expect(emailService.send).toHaveBeenCalledTimes(1);
    const enUser = recipient({ id: "u-en", displayLanguage: "en" as never });
    (repo.findProspectUsers as ReturnType<typeof vi.fn>).mockResolvedValue([enUser]);
    emailService.send.mockClear();

    const interactor2 = new SendWelcomeAndDemoInteractor(repo, emailService);
    await interactor2.invoke();

    expect(emailService.send).toHaveBeenCalledTimes(1);
  });

  it("falls back to the default locale when the user's displayLanguage is 'system'", async () => {
    const user = recipient({ id: "u3", displayLanguage: "system" as never });
    repo.findProspectUsers.mockResolvedValue([user]);

    const { SendWelcomeAndDemoInteractor } = await import("../send-welcome-and-demo.interactor");
    const interactor = new SendWelcomeAndDemoInteractor(repo, emailService);

    await interactor.invoke();

    expect(emailService.send).toHaveBeenCalledTimes(1);
    const call = emailService.send.mock.calls[0][0];
    expect(call.subject).toBeTruthy();
  });

  it("skips users whose claim returned false (already sent by a parallel worker)", async () => {
    const user = recipient({ id: "u4", displayLanguage: "en" as never });
    repo.findProspectUsers.mockResolvedValue([user]);
    repo.claimWelcomeEmailForLoginUnscoped.mockResolvedValueOnce(false);

    const { SendWelcomeAndDemoInteractor } = await import("../send-welcome-and-demo.interactor");
    const interactor = new SendWelcomeAndDemoInteractor(repo, emailService);

    await interactor.invoke();

    expect(emailService.send).not.toHaveBeenCalled();
  });

  it("skips users that already have welcomeEmailSentAt set", async () => {
    const user = recipient({ id: "u5", welcomeEmailSentAt: new Date() } as never);
    repo.findProspectUsers.mockResolvedValue([user]);

    const { SendWelcomeAndDemoInteractor } = await import("../send-welcome-and-demo.interactor");
    const interactor = new SendWelcomeAndDemoInteractor(repo, emailService);

    await interactor.invoke();

    expect(repo.claimWelcomeEmailForLoginUnscoped).not.toHaveBeenCalled();
    expect(emailService.send).not.toHaveBeenCalled();
  });

  it("claims every new membership of one login together and sends a single welcome email", async () => {
    const first = recipient({ id: "m1", email: "multi@example.com", companyId: "company-1" });
    const second = recipient({ id: "m2", email: "Multi@Example.com", companyId: "company-2" });
    const other = recipient({ id: "m3", email: "other@example.com", companyId: "company-2" });
    repo.findProspectUsers.mockResolvedValue([first, other, second]);

    const { SendWelcomeAndDemoInteractor } = await import("../send-welcome-and-demo.interactor");
    await new SendWelcomeAndDemoInteractor(repo, emailService).invoke();

    expect(repo.claimWelcomeEmailForLoginUnscoped).toHaveBeenCalledTimes(2);
    expect(repo.claimWelcomeEmailForLoginUnscoped.mock.calls[0][0]).toMatchObject({
      email: "multi@example.com",
      userIds: ["m1", "m2"],
    });
    expect(repo.claimWelcomeEmailForLoginUnscoped.mock.calls[1][0]).toMatchObject({
      email: "other@example.com",
      userIds: ["m3"],
    });
    expect(emailService.send.mock.calls.map(([email]: [{ to: string }]) => email.to)).toEqual([
      "multi@example.com",
      "other@example.com",
    ]);
  });

  it("marks a membership without sending when the login was already welcomed in another workspace", async () => {
    const joined = recipient({ id: "m4", email: "returning@example.com", companyId: "company-3" });
    repo.findProspectUsers.mockResolvedValue([joined]);
    repo.claimWelcomeEmailForLoginUnscoped.mockResolvedValueOnce(false);

    const { SendWelcomeAndDemoInteractor } = await import("../send-welcome-and-demo.interactor");
    await new SendWelcomeAndDemoInteractor(repo, emailService).invoke();

    expect(repo.claimWelcomeEmailForLoginUnscoped).toHaveBeenCalledWith(
      expect.objectContaining({ email: "returning@example.com", userIds: ["m4"], sentAt: expect.any(Date) }),
    );
    expect(emailService.send).not.toHaveBeenCalled();
  });
});
