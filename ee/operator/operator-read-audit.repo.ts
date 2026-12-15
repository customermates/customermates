import type { OperatorReadAction } from "./operator.schema";

export type OperatorReadEvent = {
  action: OperatorReadAction;
  targetCompanyId?: string | null;
  targetUserId?: string | null;
  reason?: string | null;
  metadata?: Record<string, string | number | boolean | null>;
};

export abstract class OperatorReadAuditRepo {
  abstract recordReadUnscoped(read: OperatorReadEvent): Promise<void>;
}
