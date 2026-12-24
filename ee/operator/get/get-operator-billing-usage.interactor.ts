import type { BillingUsageLedger, GetOperatorBillingUsageRepo } from "./get-operator-billing-usage.repo";
import type { GetOperatorBillingUsageData, OperatorBillingUsageDto } from "../billing-usage.schema";
import type { OperatorReadAuditRepo } from "../operator-read-audit.repo";
import type { Validated } from "@/core/validation/validation.utils";

import { failNotFound } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { OperatorReadInteractor } from "@/core/decorators/operator-interactor.decorator";
import { Validate } from "@/core/decorators/validate.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";
import { billingUsageWindow, subscriptionSummary, workspaceBillingUsage, workspaceExistsIn } from "../billing-usage";
import { firstStepsSummary } from "../first-steps";
import { operatorCollator } from "../operator-collator";
import { workspaceAcquisition, workspaceActivation } from "../workspace-measurement";
import { GetOperatorBillingUsageSchema, OperatorBillingUsageDtoSchema } from "../billing-usage.schema";
import { OPERATOR_AUDIT_ACTION } from "../operator.schema";

@OperatorReadInteractor
export class GetOperatorBillingUsageInteractor {
  constructor(
    private readonly repo: GetOperatorBillingUsageRepo,
    private readonly audit: OperatorReadAuditRepo,
  ) {}

  @Validate(GetOperatorBillingUsageSchema)
  @ValidateOutput(OperatorBillingUsageDtoSchema)
  async invoke(data: GetOperatorBillingUsageData): Validated<OperatorBillingUsageDto> {
    const window = billingUsageWindow(data.month);
    const ledger = await this.repo.readBillingUsageLedgerUnscoped({
      companyId: data.companyId,
      from: window.from,
      before: window.to,
    });

    if (data.companyId && !ledger.workspaces.some((workspace) => workspace.companyId === data.companyId))
      return failNotFound(CustomErrorCode.userNotFound);

    const intervalsByCompany = new Map<string, BillingUsageLedger["intervals"]>();
    for (const interval of ledger.intervals) {
      const companyIntervals = intervalsByCompany.get(interval.companyId) ?? [];
      companyIntervals.push(interval);
      intervalsByCompany.set(interval.companyId, companyIntervals);
    }

    const listed = ledger.workspaces.filter((workspace) =>
      data.companyId ? workspace.companyId === data.companyId : workspaceExistsIn(workspace, window),
    );
    const [measurements, accountsWithoutWorkspace] = await Promise.all([
      this.repo.readWorkspaceMeasurementsUnscoped(listed.filter((workspace) => workspace.deletedAt === null)),
      data.companyId ? null : this.repo.countAccountsWithoutWorkspaceUnscoped({ from: window.from, before: window.to }),
    ]);
    const now = new Date();

    const collator = operatorCollator();
    const workspaces = listed
      .map((workspace) => {
        const measurement = measurements.get(workspace.companyId);
        return {
          ...workspaceBillingUsage({
            workspace,
            intervals: intervalsByCompany.get(workspace.companyId) ?? [],
            window,
            includeDetails: Boolean(data.companyId),
          }),
          acquisition: measurement ? workspaceAcquisition(measurement, workspace.ownerEmail) : null,
          activation: measurement
            ? workspaceActivation({ row: measurement, createdAt: workspace.createdAt, now })
            : null,
        };
      })
      .sort(
        (a, b) =>
          b.seats.count - a.seats.count ||
          b.channels.peak - a.channels.peak ||
          collator.compare(a.workspaceLabel, b.workspaceLabel) ||
          collator.compare(a.companyId, b.companyId),
      );

    await this.audit.recordReadUnscoped({
      action: OPERATOR_AUDIT_ACTION.billingUsageRead,
      targetCompanyId: data.companyId ?? null,
      reason: data.reason,
      metadata: { month: window.month },
    });

    return {
      ok: true,
      data: {
        month: window.month,
        from: window.from,
        to: window.to,
        monthComplete: window.to.getTime() <= Date.now(),
        recordingStartedAt: ledger.recordingStartedAt,
        subscriptions: subscriptionSummary(workspaces),
        firstSteps: firstStepsSummary({ workspaces, window, accountsWithoutWorkspace }),
        workspaces,
      },
    };
  }
}
