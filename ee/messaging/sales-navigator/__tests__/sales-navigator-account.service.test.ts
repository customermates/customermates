import { beforeEach, describe, expect, it, vi } from "vitest";

import { MessagingProvider } from "@/generated/prisma";

import { createMockUser } from "@/tests/helpers/mock-user";
import { MOCK_ENV_MODULE, createMockDiModule, MOCK_ZOD_MODULE } from "@/tests/helpers/interactor-test-setup";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { createZodError } from "@/core/validation/validation.utils";

const mockUser = createMockUser();

vi.mock("@/env", () => MOCK_ENV_MODULE);
vi.mock("@/core/di", () => createMockDiModule(() => mockUser));
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);
vi.mock("next-intl/server", () => ({
  getTranslations: () => Promise.resolve(Object.assign((key: string) => key, { raw: (key: string) => key })),
  getLocale: () => Promise.resolve("en"),
}));

const { SalesNavigatorAccountService } = await import("../sales-navigator-account.service");
const { LinkedinBrowseSalesListInteractor } = await import("../linkedin-browse-sales-list.interactor");
const { LinkedinListSalesListsInteractor } = await import("../linkedin-list-sales-lists.interactor");
const { LinkedinListSalesSearchParametersInteractor } = await import(
  "../linkedin-list-sales-search-parameters.interactor"
);
const { LinkedinSaveToSalesListInteractor } = await import("../linkedin-save-to-sales-list.interactor");
const { LinkedinSearchSalesCompaniesInteractor } = await import("../linkedin-search-sales-companies.interactor");
const { LinkedinSearchSalesNavigatorInteractor } = await import("../linkedin-search-sales-navigator.interactor");
const { LinkedinSearchSalesPeopleInteractor } = await import("../linkedin-search-sales-people.interactor");

const ACCOUNT_ID = "11111111-1111-4111-8111-111111111111";
const WITHOUT_SALES_NAVIGATOR = [["classic"], ["recruiter"], ["classic", "recruiter"]];
const WITH_SALES_NAVIGATOR = [
  ["sales_navigator"],
  ["classic", "sales_navigator"],
  ["classic", "sales_navigator", "recruiter"],
];
const UNKNOWN: string[] = [];
const EVERY_LIST = [UNKNOWN, ...WITHOUT_SALES_NAVIGATOR, ...WITH_SALES_NAVIGATOR];
const OTHER_PROVIDERS = Object.values(MessagingProvider).filter((provider) => provider !== "linkedin");

const DENIAL = {
  ok: false,
  error: createZodError("messagingRequiresPro", [], { entitlement: "messagingRequiresPro" }),
  code: "messagingRequiresPro",
};

const accountOf = (provider: MessagingProvider, linkedinProducts: string[]) => ({
  provider,
  linkedinProducts,
  unipileAccountId: "acc_1",
});

function serviceFor(account: ReturnType<typeof accountOf>, denial: typeof DENIAL | null = null) {
  const accountRepo = { findUsableAccountByIdOrThrow: vi.fn().mockResolvedValue(account) };
  const entitlements = { require: vi.fn().mockResolvedValue(denial) };
  return {
    accountRepo,
    entitlements,
    service: new SalesNavigatorAccountService(accountRepo as never, entitlements),
  };
}

function issueOf(result: Awaited<ReturnType<InstanceType<typeof SalesNavigatorAccountService>["usableAccount"]>>) {
  if (result.ok) throw new Error("expected a refusal");
  return result.error.issues[0];
}

beforeEach(() => vi.clearAllMocks());

describe("the account for Sales Navigator", () => {
  it("refuses every account when the plan has no messaging, before it looks the account up", async () => {
    for (const provider of Object.values(MessagingProvider)) {
      for (const products of EVERY_LIST) {
        const { accountRepo, entitlements, service } = serviceFor(accountOf(provider, products), DENIAL);

        expect(await service.usableAccount(ACCOUNT_ID)).toBe(DENIAL);
        expect(entitlements.require).toHaveBeenCalledExactlyOnceWith("messaging");
        expect(accountRepo.findUsableAccountByIdOrThrow).not.toHaveBeenCalled();
      }
    }
  });

  it("passes the error of an account nobody may use on", async () => {
    const { accountRepo, service } = serviceFor(accountOf("linkedin", ["sales_navigator"]));
    const missing = new Error("no account");
    accountRepo.findUsableAccountByIdOrThrow.mockRejectedValue(missing);

    await expect(service.usableAccount(ACCOUNT_ID)).rejects.toBe(missing);
  });

  it.each(OTHER_PROVIDERS)("refuses an account of %s and names it, whatever products it lists", async (provider) => {
    for (const products of EVERY_LIST) {
      const { service } = serviceFor(accountOf(provider, products));

      expect(issueOf(await service.usableAccount(ACCOUNT_ID))).toEqual({
        code: "custom",
        message: CustomErrorCode.salesNavigatorRequiresLinkedin,
        path: [],
        params: { provider, error: CustomErrorCode.salesNavigatorRequiresLinkedin },
      });
    }
  });

  it.each(WITHOUT_SALES_NAVIGATOR.map((products) => ({ products })))(
    "refuses a LinkedIn account that has only $products",
    async ({ products }) => {
      const { service } = serviceFor(accountOf("linkedin", products));

      expect(issueOf(await service.usableAccount(ACCOUNT_ID))).toEqual({
        code: "custom",
        message: CustomErrorCode.salesNavigatorNotAvailable,
        path: [],
        params: { error: CustomErrorCode.salesNavigatorNotAvailable, kind: "unavailable" },
      });
    },
  );

  it.each([UNKNOWN, ...WITH_SALES_NAVIGATOR].map((products) => ({ products })))(
    "returns a LinkedIn account that lists $products",
    async ({ products }) => {
      const account = accountOf("linkedin", products);
      const { accountRepo, service } = serviceFor(account);

      expect(await service.usableAccount(ACCOUNT_ID)).toEqual({ ok: true, data: account });
      expect(accountRepo.findUsableAccountByIdOrThrow).toHaveBeenCalledExactlyOnceWith(ACCOUNT_ID);
    },
  );
});

const INTERACTORS = [
  { Interactor: LinkedinListSalesListsInteractor, call: "listSalesLists", input: {} },
  { Interactor: LinkedinBrowseSalesListInteractor, call: "browseSalesList", input: { listId: "list_1" } },
  {
    Interactor: LinkedinSaveToSalesListInteractor,
    call: "saveToSalesList",
    input: { listId: "list_1", providerId: "person_1" },
  },
  {
    Interactor: LinkedinSearchSalesNavigatorInteractor,
    call: "searchSalesNavigator",
    input: { url: "https://www.linkedin.com/sales/search/people" },
  },
  { Interactor: LinkedinSearchSalesPeopleInteractor, call: "searchSalesPeople", input: {} },
  { Interactor: LinkedinSearchSalesCompaniesInteractor, call: "searchSalesCompanies", input: {} },
  {
    Interactor: LinkedinListSalesSearchParametersInteractor,
    call: "listSalesSearchParameters",
    input: { type: "LOCATION" },
  },
];

describe.each(INTERACTORS)("$call asks for the account first", ({ Interactor, call, input }) => {
  const request = { connectedAccountId: ACCOUNT_ID, ...input } as never;

  it("returns the refusal and asks the provider nothing", async () => {
    const accounts = { usableAccount: vi.fn().mockResolvedValue(DENIAL) };
    const provider = vi.fn();

    const result = await new Interactor(accounts, { [call]: provider } as never).invoke(request);

    expect(result).toEqual(DENIAL);
    expect(accounts.usableAccount).toHaveBeenCalledExactlyOnceWith(ACCOUNT_ID);
    expect(provider).not.toHaveBeenCalled();
  });

  it("asks the provider with that account and returns its failure", async () => {
    const account = accountOf("linkedin", ["sales_navigator"]);
    const accounts = { usableAccount: vi.fn().mockResolvedValue({ ok: true, data: account }) };
    const provider = vi
      .fn()
      .mockResolvedValue({ ok: false, error: CustomErrorCode.unipileRateLimit, retryAfterSeconds: 30 });

    const result = await new Interactor(accounts, { [call]: provider } as never).invoke(request);

    expect(provider).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ accountId: "acc_1" }));
    expect(result).toMatchObject({
      ok: false,
      error: { issues: [{ params: { error: CustomErrorCode.unipileRateLimit } }] },
    });
  });
});
