CREATE TABLE "Passkey" (
    "id" TEXT NOT NULL,
    "authUserId" TEXT NOT NULL,
    "credentialId" TEXT NOT NULL,
    "publicKey" BYTEA NOT NULL,
    "counter" BIGINT NOT NULL DEFAULT 0,
    "transports" TEXT[],
    "name" VARCHAR(100) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),

    CONSTRAINT "Passkey_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PasskeySession" (
    "sessionId" TEXT NOT NULL,
    "challenge" TEXT,
    "challengePurpose" TEXT,
    "challengeExpiresAt" TIMESTAMP(3),
    "confirmedAt" TIMESTAMP(3),
    "passkeyId" TEXT,

    CONSTRAINT "PasskeySession_pkey" PRIMARY KEY ("sessionId")
);

CREATE TABLE "RecordConfirmationRule" (
    "companyId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "typeId" TEXT NOT NULL,
    "fieldId" TEXT NOT NULL,
    "optionId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecordConfirmationRule_pkey" PRIMARY KEY ("companyId", "id")
);

CREATE UNIQUE INDEX "Passkey_credentialId_key" ON "Passkey"("credentialId");

CREATE INDEX "Passkey_authUserId_idx" ON "Passkey"("authUserId");

CREATE INDEX "PasskeySession_passkeyId_idx" ON "PasskeySession"("passkeyId");

CREATE UNIQUE INDEX "RecordConfirmationRule_companyId_fieldId_optionId_key" ON "RecordConfirmationRule"("companyId", "fieldId", "optionId");

ALTER TABLE "Passkey" ADD CONSTRAINT "Passkey_authUserId_fkey" FOREIGN KEY ("authUserId") REFERENCES "AuthUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PasskeySession" ADD CONSTRAINT "PasskeySession_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "AuthSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PasskeySession" ADD CONSTRAINT "PasskeySession_passkeyId_fkey" FOREIGN KEY ("passkeyId") REFERENCES "Passkey"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "RecordConfirmationRule" ADD CONSTRAINT "RecordConfirmationRule_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
