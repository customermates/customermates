import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { MOCK_ENV_MODULE, MOCK_ZOD_MODULE } from "@/tests/helpers/interactor-test-setup";

vi.mock("@/env", () => MOCK_ENV_MODULE);
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);
vi.mock("@/core/di", () => ({ getLookupAddressInteractor: vi.fn(), getCheckAddressInteractor: vi.fn() }));

import { RecordScalarSchema } from "@/features/records/record-model.schema";
import { checkAddressTool } from "../address.mcp-tools";
import { mcpToolInputSchema } from "../mcp-workspace-argument";

describe("address country codes", () => {
  it("accepts an upper-case country code in check_address and normalises it", () => {
    expect(checkAddressTool.inputSchema.parse({ postalCode: "68259", countryCode: "DE" })).toMatchObject({
      countryCode: "de",
    });
  });

  it("accepts an upper-case country code in an address value and stores it in lower case", () => {
    const parsed = RecordScalarSchema.parse({
      kind: "address",
      value: { street: "Hauptstraße 5", postalCode: "68259", city: "Mannheim", countryCode: "DE" },
    });

    expect(parsed).toMatchObject({ kind: "address", value: { countryCode: "de" } });
  });

  it("still refuses a value that is not a two-letter code", () => {
    expect(checkAddressTool.inputSchema.safeParse({ countryCode: "Germany" }).success).toBe(false);
  });

  it("publishes the accepted pattern in the check_address input schema", () => {
    const schema = z.toJSONSchema(mcpToolInputSchema(checkAddressTool), { target: "draft-07", io: "input" });
    const property = (schema.properties?.countryCode ?? {}) as { anyOf?: { pattern?: string }[]; pattern?: string };
    const patterns = [property.pattern, ...(property.anyOf ?? []).map((option) => option.pattern)].filter(Boolean);

    expect(patterns).toContain("^[A-Za-z]{2}$");
  });
});
