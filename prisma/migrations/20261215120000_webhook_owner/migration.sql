-- Webhooks have an owner: the member who created them. Deliveries follow the owner's current access.
ALTER TABLE "Webhook" ADD COLUMN "ownerUserId" TEXT;

-- Existing webhooks get the workspace's first administrator as owner (the earliest active one, else the earliest).
UPDATE "Webhook" AS w
SET "ownerUserId" = (
  SELECT u."id"
  FROM "User" AS u
  JOIN "UserRole" AS r ON r."id" = u."roleId" AND r."companyId" = u."companyId"
  WHERE u."companyId" = w."companyId" AND r."isSystemRole"
  ORDER BY (u."status" = 'active') DESC, u."createdAt" ASC, u."id" ASC
  LIMIT 1
)
WHERE w."ownerUserId" IS NULL;

CREATE INDEX "Webhook_ownerUserId_idx" ON "Webhook"("ownerUserId");

ALTER TABLE "Webhook" ADD CONSTRAINT "Webhook_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
