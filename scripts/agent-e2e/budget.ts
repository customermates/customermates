import { open, readFile, rename, rm, writeFile } from "node:fs/promises";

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
const LOCK_WAIT_MS = 10_000;
const LOCK_RETRY_MS = 100;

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

async function readBudgetLedger(path: string): Promise<BudgetLedger> {
  return BudgetLedgerSchema.parse(JSON.parse(await readFile(path, "utf8")));
}

async function holdBudgetLock(lockPath: string, waitMs: number) {
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      await (await open(lockPath, "wx")).close();
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if (Date.now() >= deadline)
        throw new Error(
          `The budget file is locked by another run. If no run is writing it, remove ${lockPath} and start again.`,
        );
      await new Promise((retry) => setTimeout(retry, LOCK_RETRY_MS));
    }
  }
}

export async function updateBudgetLedger(
  path: string,
  update: (ledger: BudgetLedger) => BudgetLedger,
  waitMs = LOCK_WAIT_MS,
): Promise<BudgetLedger> {
  const lockPath = `${path}.lock`;
  await holdBudgetLock(lockPath, waitMs);
  try {
    const next = BudgetLedgerSchema.parse(update(await readBudgetLedger(path)));
    const written = `${path}.${process.pid}.tmp`;
    await writeFile(written, `${JSON.stringify(next, null, 2)}\n`, "utf8");
    await rename(written, path);
    return next;
  } finally {
    await rm(lockPath, { force: true });
  }
}
