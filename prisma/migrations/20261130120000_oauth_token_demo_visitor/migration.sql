ALTER TABLE "OauthAccessToken" ADD COLUMN "visitorSessionId" TEXT;

CREATE INDEX "OauthAccessToken_visitorSessionId_idx" ON "OauthAccessToken"("visitorSessionId");
