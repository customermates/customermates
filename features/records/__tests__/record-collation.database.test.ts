import { describe, expect, it, vi } from "vitest";

import { Prisma } from "@/generated/prisma";
import { FORMATTING_LOCALES } from "@/i18n/locale-registry";
import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";

import { recordCollation } from "../record-collation";

vi.mock("@/env", () => ({
  env: {
    APP_MODE: "cloud",
    BASE_URL: "http://127.0.0.1:4000",
    DATABASE_URL: process.env.DATABASE_URL,
    NODE_ENV: "test",
  },
}));

const { prisma } = await import("@/prisma/db");
const { runWithoutTenant } = await import("@/core/decorators/tenant-context");

const describeDatabase = getLocalDatabaseTestUrl() ? describe : describe.skip;

describeDatabase("the sort order of records", () => {
  it.each(FORMATTING_LOCALES)("exists in the database for %s", async (locale) => {
    const rows = await runWithoutTenant(() =>
      prisma.$queryRaw<Array<{ name: string }>>(
        Prisma.sql`SELECT name FROM unnest(ARRAY['Mapa', 'Łódka', 'lampa', 'Água', 'zebra', 'Banco']) AS name
          ORDER BY name COLLATE ${recordCollation(locale)}`,
      ),
    );

    expect(rows.map((row) => row.name)).toEqual(["Água", "Banco", "lampa", "Łódka", "Mapa", "zebra"]);
  });
});
