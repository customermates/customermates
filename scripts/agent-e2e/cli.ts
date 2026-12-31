import type { ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";

import type { PrismaClient } from "@/generated/prisma";
import type { AgentE2eCase, CaseVerdict } from "./cases";
import type { AgentE2eFlags } from "./env";
import type { Fixture } from "./fixture";
import type { CaseRow } from "./report";
import type { ApprovalResponder } from "./turn";

import { MINUTE_MS } from "@/core/utils/date";

import { reserveBudgetRun, settleBudgetRun, updateBudgetLedger } from "./budget";
import { requireAgentE2eEnvironment, serverEnvironment } from "./env";
import { seedAgentE2eFixture } from "./fixture";
import {
  admitsNextCase,
  answerModeFailure,
  expectedAnswerMode,
  FALLBACK_FIXTURE_CREDITS,
  microcentsToUsd,
  openingReserveMicrocents,
  renderSummary,
  renderTable,
  usdToMicrocents,
} from "./report";
import { runBuild, SERVER_LOG, startServer, stopServer } from "./server";
import { runCaseTurn } from "./turn";
import { selectAgentE2eCases } from "./workflow-cases";

const SETTLE_TIMEOUT_MS = MINUTE_MS;
const RESPOND_RETRY_DELAYS_MS = [0, 500, 1_500, 4_000] as const;

type Environment = Record<string, string | undefined>;

type CaseReply = CaseRow & {
  prompt: string;
  locale: string;
  reply: string;
  toolNames: readonly string[];
  approvalsRequested: number;
  terminalCode: string | null;
};

const delay = (ms: number) => new Promise((resolveDelay) => setTimeout(resolveDelay, ms));

async function createClient(databaseUrl: string): Promise<PrismaClient> {
  const [{ PrismaPg }, { PrismaClient: Client }] = await Promise.all([
    import("@prisma/adapter-pg"),
    import("@/generated/prisma"),
  ]);
  return new Client({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
}

const monthStartOf = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

async function platformSpendCommitmentMicrocents(prisma: PrismaClient, now: Date) {
  const [platform, platformReserved] = await Promise.all([
    prisma.hostedAiPlatformUsage.aggregate({
      where: { accrualMonth: monthStartOf(now) },
      _sum: { costMicrocents: true },
    }),
    prisma.hostedAiPlatformReservation.aggregate({ _sum: { reservedMicrocents: true } }),
  ]);
  return (platform._sum.costMicrocents ?? 0n) + BigInt(platformReserved._sum.reservedMicrocents ?? 0);
}

async function hostedSpendCommitmentMicrocents(prisma: PrismaClient, now: Date, platformMicrocents: bigint) {
  const [settled, reserved] = await Promise.all([
    prisma.agentUsageEvent.aggregate({
      where: { state: "settled", settledAt: { gte: monthStartOf(now) } },
      _sum: { costMicrocents: true },
    }),
    prisma.agentUsageEvent.aggregate({
      where: { state: { in: ["reserved", "retained"] } },
      _sum: { reservedMicrocents: true },
    }),
  ]);
  return (settled._sum.costMicrocents ?? 0n) + (reserved._sum.reservedMicrocents ?? 0n) + platformMicrocents;
}

async function companySpendMicrocents(prisma: PrismaClient, companyId: string) {
  const events = await prisma.agentUsageEvent.findMany({
    where: { companyId },
    select: { state: true, costMicrocents: true, reservedMicrocents: true },
  });
  return events.reduce(
    (sum, event) =>
      sum +
      Number(
        event.state === "reserved" || event.state === "retained" ? event.reservedMicrocents : event.costMicrocents,
      ),
    0,
  );
}

async function waitForSettlement(prisma: PrismaClient, companyId: string) {
  const deadline = Date.now() + SETTLE_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const open = await prisma.agentUsageEvent.count({ where: { companyId, state: { in: ["reserved", "retained"] } } });
    if (!open) return true;
    await delay(1_000);
  }
  return false;
}

async function signQueueDeliveries(authSecret: string | undefined) {
  const [{ getWorld, setWorld }, { guardWorkflowQueue, workflowQueueKey }] = await Promise.all([
    import("workflow/runtime"),
    import("@/core/security/workflow-queue-guard"),
  ]);
  setWorld(guardWorkflowQueue(await getWorld(), workflowQueueKey(authSecret)));
}

function approvalResponder(fixture: Fixture, authSecret: string | undefined): ApprovalResponder {
  let signed: Promise<void> | null = null;
  return async (conversationId, requestId, decision) => {
    signed ??= signQueueDeliveries(authSecret);
    await signed;
    const { respondToApprovalAs } = await import("@/tests/helpers/agent-e2e-responder");
    for (const wait of RESPOND_RETRY_DELAYS_MS) {
      if (wait) await delay(wait);
      const result = await respondToApprovalAs(
        { companyId: fixture.companyId, userId: fixture.userId },
        { conversationId, requestId, decision },
      );
      if (!result.ok) throw new Error(`approval response failed: ${JSON.stringify(result.error)}`);
      if (result.data.resumed) return;
    }
    throw new Error(`approval ${requestId} did not resume its workflow hook`);
  };
}

async function runCase(args: {
  appUrl: string;
  prisma: PrismaClient;
  fixture: Fixture;
  testCase: AgentE2eCase;
  expected: ReturnType<typeof expectedAnswerMode>;
  respond: ApprovalResponder;
}): Promise<CaseReply> {
  const context = { prisma: args.prisma, fixture: args.fixture };
  await args.testCase.prepare?.(context);
  const before = await companySpendMicrocents(args.prisma, args.fixture.companyId);
  const turn = await runCaseTurn(args);
  const accepted = args.testCase.acceptedTerminalCodes ?? ["completed"];
  const modeFailure = answerModeFailure(turn.observation, args.expected);
  let verdict: CaseVerdict;
  if (turn.error) verdict = { pass: false, reason: turn.error };
  else if (!turn.observation.terminalCode || !accepted.includes(turn.observation.terminalCode))
    verdict = { pass: false, reason: `turn ended ${turn.observation.terminalCode ?? "without a terminal code"}` };
  else if (modeFailure) verdict = { pass: false, reason: modeFailure };
  else {
    verdict = await args.testCase
      .check(turn.observation, context)
      .catch((error: unknown) => ({ pass: false, reason: `check threw: ${String(error)}` }));
  }
  const settled = await waitForSettlement(args.prisma, args.fixture.companyId);
  const cost = (await companySpendMicrocents(args.prisma, args.fixture.companyId)) - before;
  return {
    id: args.testCase.id,
    pass: verdict.pass && settled,
    reason: settled ? verdict.reason : `${verdict.reason}; usage did not settle`,
    model: [...new Set(turn.observation.modelSpecs)].join(", ") || "-",
    costMicrocents: cost,
    rounds: turn.rounds,
    firstOutputMs: turn.timing.firstOutputMs,
    firstTextMs: turn.timing.firstTextMs,
    totalMs: turn.totalMs,
    prompt: args.testCase.prompt,
    locale: args.testCase.locale,
    reply: turn.observation.reply,
    toolNames: turn.observation.toolNames,
    approvalsRequested: turn.observation.approvalsRequested,
    terminalCode: turn.observation.terminalCode,
  };
}

function runLabel(flags: AgentE2eFlags, cases: readonly AgentE2eCase[]) {
  const mode = flags.expectFallback ? "advanced, fallback expected" : flags.advanced ? "advanced" : "standard";
  return `${flags.suite} suite, ${mode}, ${cases.length} cases`;
}

export async function runAgentE2e(flags: AgentE2eFlags, launchEnvironment: Environment): Promise<number> {
  const environment = requireAgentE2eEnvironment(flags, launchEnvironment);
  const cases = selectAgentE2eCases(flags);
  const capMicrocents = usdToMicrocents(flags.capUsd);
  const openingReserve = openingReserveMicrocents(flags);
  if (openingReserve > capMicrocents)
    throw new Error(
      `--advanced needs a cap of at least US$${(Math.ceil(microcentsToUsd(openingReserve) * 100) / 100).toFixed(2)}: an advanced turn starts only when its first round and a second round are covered, so a smaller cap makes every case fall back to the standard model.`,
    );
  const prisma = await createClient(environment.databaseUrl);
  const budgetRunId = randomUUID();
  if (flags.budgetFile) {
    const run = { id: budgetRunId, label: runLabel(flags, cases), startedAt: new Date().toISOString() };
    await updateBudgetLedger(flags.budgetFile, (ledger) => reserveBudgetRun(ledger, { ...run, capUsd: flags.capUsd }));
  }
  let server: ChildProcess | null = null;
  let fixture: Fixture | null = null;
  let platformBefore = 0n;
  try {
    if (flags.build) {
      await runBuild({
        ...launchEnvironment,
        NEXT_PUBLIC_ERROR_REPORTING_PROVIDER: "off",
      });
    }
    await rm(environment.workflowDataDir, { recursive: true, force: true });
    await mkdir(environment.workflowDataDir, { recursive: true });
    const startedAt = new Date();
    platformBefore = await platformSpendCommitmentMicrocents(prisma, startedAt);
    const monthlyCap =
      (await hostedSpendCommitmentMicrocents(prisma, startedAt, platformBefore)) + BigInt(capMicrocents);
    const seeded = await seedAgentE2eFixture(prisma, {
      creditsPerUser: flags.expectFallback ? FALLBACK_FIXTURE_CREDITS : Math.ceil(flags.capUsd * 100),
      authSecret: launchEnvironment.BETTER_AUTH_SECRET ?? "",
    });
    fixture = seeded;
    console.log(
      `agent:e2e: workspace ${seeded.companyId}, ${runLabel(flags, cases)}, cap US$${flags.capUsd.toFixed(2)}`,
    );
    server = await startServer({
      port: flags.port,
      appUrl: environment.appUrl,
      environment: serverEnvironment({
        appUrl: environment.appUrl,
        port: flags.port,
        workflowDataDir: environment.workflowDataDir,
        monthlySpendCapMicrocents: monthlyCap,
        advanced: flags.advanced,
        environment: launchEnvironment,
      }),
    });

    const expected = expectedAnswerMode(flags);
    const respond = approvalResponder(seeded, launchEnvironment.BETTER_AUTH_SECRET);
    const rows: CaseReply[] = [];
    const skipped: string[] = [];
    for (const testCase of cases) {
      const spent = await companySpendMicrocents(prisma, seeded.companyId);
      if (!admitsNextCase(spent, capMicrocents, rows, openingReserve)) {
        skipped.push(testCase.id);
        continue;
      }
      const row = await runCase({ appUrl: environment.appUrl, prisma, fixture: seeded, testCase, expected, respond });
      rows.push(row);
      console.log(
        `${row.pass ? "pass" : "FAIL"} ${row.id}: ${row.reason} (US$${microcentsToUsd(row.costMicrocents).toFixed(4)})`,
      );
    }
    const total = await companySpendMicrocents(prisma, seeded.companyId);
    console.log("");
    console.log(renderTable(rows));
    console.log(renderSummary(rows, total, skipped));
    if (flags.repliesFile) await writeFile(flags.repliesFile, `${JSON.stringify(rows, null, 2)}\n`, "utf8");
    const failed = rows.some((row) => !row.pass) || skipped.length > 0;
    if (failed) console.log(`server log: ${SERVER_LOG}`);
    return failed ? 1 : 0;
  } finally {
    if (server) await stopServer(server);
    try {
      if (flags.budgetFile) {
        const platformSpent = fixture
          ? (await platformSpendCommitmentMicrocents(prisma, new Date())) - platformBefore
          : 0n;
        const spent =
          (fixture ? await companySpendMicrocents(prisma, fixture.companyId) : 0) + Math.max(0, Number(platformSpent));
        await updateBudgetLedger(flags.budgetFile, (ledger) =>
          settleBudgetRun(ledger, budgetRunId, microcentsToUsd(spent)),
        );
        console.log(`budget file: this run spent or holds US$${microcentsToUsd(spent).toFixed(4)}`);
      }
    } finally {
      await prisma.$disconnect();
    }
  }
}
