import { readFile, writeFile } from "node:fs/promises";

import { z } from "zod";

const BudgetRunSchema = z.object({
  id: z.string().min(1),
  label: z.string(),
  startedAt: z.string(),
  capUsd: z.number().positive(),
  spentUsd: z.number().nonnegative().nullable(),
});

const BudgetLedgerSchema = z.object({
  budgetUsd: z.number().positive(),
  runs: z.array(BudgetRunSchema),
});

export type BudgetLedger = z.infer<typeof BudgetLedgerSchema>;
type BudgetRun = z.infer<typeof BudgetRunSchema>;

const CENT_FRACTION = 1e6;

const exact = (usd: number) => Math.round(usd * CENT_FRACTION) / CENT_FRACTION;

export function committedBudgetUsd(ledger: BudgetLedger) {
  return exact(ledger.runs.reduce((sum, run) => sum + (run.spentUsd ?? run.capUsd), 0));
}

export function reserveBudgetRun(ledger: BudgetLedger, run: Omit<BudgetRun, "spentUsd">): BudgetLedger {
  if (ledger.runs.some((entry) => entry.id === run.id)) throw new Error(`The budget file already holds run ${run.id}.`);
  const committed = committedBudgetUsd(ledger);
  if (exact(committed + run.capUsd) > ledger.budgetUsd)
    throw new Error(
      `The budget of US$${ledger.budgetUsd.toFixed(2)} does not cover this run: US$${committed.toFixed(4)} is spent or held by earlier runs, and this run may spend up to US$${run.capUsd.toFixed(2)}.`,
    );
  return { ...ledger, runs: [...ledger.runs, { ...run, spentUsd: null }] };
}

export function settleBudgetRun(ledger: BudgetLedger, id: string, spentUsd: number): BudgetLedger {
  if (!ledger.runs.some((entry) => entry.id === id)) throw new Error(`The budget file holds no run ${id}.`);
  return {
    ...ledger,
    runs: ledger.runs.map((entry) => (entry.id === id ? { ...entry, spentUsd: exact(spentUsd) } : entry)),
  };
}

export async function readBudgetLedger(path: string): Promise<BudgetLedger> {
  return BudgetLedgerSchema.parse(JSON.parse(await readFile(path, "utf8")));
}

export async function writeBudgetLedger(path: string, ledger: BudgetLedger) {
  await writeFile(path, `${JSON.stringify(BudgetLedgerSchema.parse(ledger), null, 2)}\n`, "utf8");
}
