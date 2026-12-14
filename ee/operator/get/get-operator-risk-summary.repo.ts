import type { OperatorRiskSummaryDto } from "../operator-lists.schema";

export abstract class GetOperatorRiskSummaryRepo {
  abstract getRiskSummaryUnscoped(now?: Date): Promise<OperatorRiskSummaryDto>;
}
