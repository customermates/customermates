import { describe, expect, it, vi } from "vitest";

import { SOLUTION_CATALOG, SOLUTION_DATA_LOCALES } from "@/core/solutions/solution-catalog";
import { PublicFormConfigSchema } from "@/features/public-form/public-form.schema";
import { formCannotSaveRecords } from "@/features/public-form/public-form-config-validation";
import type { PrismaClient } from "@/generated/prisma";

import { solutionWorkspacePlans } from "../seeds/solutions/seed-solutions";
import { buildSolutionExampleForm, seedSolutionExampleForm } from "../seeds/solutions/solution-forms";

const plans = solutionWorkspacePlans().filter(({ workspace }) => !workspace.team);

describe("example form of every demo workspace", () => {
  it("covers every solution in every data locale except the team workspace, which keeps its own form", () => {
    expect(plans).toHaveLength(SOLUTION_CATALOG.length * SOLUTION_DATA_LOCALES.length - 1);
  });

  it.each(plans.map((plan) => [plan.workspace.slug, plan] as const))(
    "%s gets a valid form that can save records, in its own language, by its admin",
    (_slug, { workspace, content, model }) => {
      const form = buildSolutionExampleForm(workspace, content, model);
      const config = PublicFormConfigSchema.parse(form.config);

      expect(formCannotSaveRecords(config, model, form.typeId)).toBe(false);
      expect(config.locale).toBe(workspace.locale);
      expect(config.title).toContain(content.companyName);
      expect(form.createdById).toBe(workspace.memberId);
      expect(form.id).toContain(`-${workspace.tag}-`);
      expect(buildSolutionExampleForm(workspace, content, model)).toEqual(form);
    },
  );

  it("gives every workspace its own form id", () => {
    const ids = plans.map(({ workspace, content, model }) => buildSolutionExampleForm(workspace, content, model).id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("seedSolutionExampleForm", () => {
  const { workspace, content, model } = plans[0];
  const form = buildSolutionExampleForm(workspace, content, model);

  function fakePrisma(foreign: { id: string } | null) {
    const prisma = {
      publicForm: {
        findFirst: vi.fn(() => Promise.resolve(foreign)),
        upsert: vi.fn(() => Promise.resolve({})),
        deleteMany: vi.fn(() => Promise.resolve({ count: 0 })),
      },
    };
    return { prisma, client: prisma as unknown as PrismaClient };
  }

  it("writes the form inside its workspace and removes only its own retired example forms", async () => {
    const { prisma, client } = fakePrisma(null);
    await seedSolutionExampleForm(client, workspace, form);

    expect(prisma.publicForm.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: form.id },
        create: expect.objectContaining({ companyId: workspace.companyId, enabled: true, submissionCount: 0 }),
      }),
    );
    expect(prisma.publicForm.deleteMany).toHaveBeenCalledWith({
      where: { companyId: workspace.companyId, id: { startsWith: `7f000000-${workspace.tag}-`, notIn: [form.id] } },
    });
  });

  it("leaves a form someone made on the deals list alone", async () => {
    const { prisma, client } = fakePrisma({ id: "someone-else" });
    await seedSolutionExampleForm(client, workspace, form);

    expect(prisma.publicForm.upsert).not.toHaveBeenCalled();
    expect(prisma.publicForm.deleteMany).toHaveBeenCalledWith({
      where: { companyId: workspace.companyId, id: { startsWith: `7f000000-${workspace.tag}-`, notIn: [] } },
    });
  });
});
