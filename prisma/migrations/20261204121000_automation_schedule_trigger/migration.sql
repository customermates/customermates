ALTER TYPE "AutomationTriggerKind" ADD VALUE 'schedule';

ALTER TABLE "AutomationRule" ADD COLUMN "nextFireAt" TIMESTAMP(3);

CREATE INDEX "AutomationRule_enabled_triggerKind_nextFireAt_idx" ON "AutomationRule"("enabled", "triggerKind", "nextFireAt");
