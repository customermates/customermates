-- Appearance and availability settings per booking page. Every default keeps existing pages as they are.
CREATE TYPE "BookingNameShown" AS ENUM ('host', 'workspace', 'hostAndWorkspace', 'custom', 'none');

CREATE TYPE "BookingImageShown" AS ENUM ('workspaceLogo', 'hostPhoto', 'uploaded', 'initials', 'none');

ALTER TABLE "BookingLink"
  ADD COLUMN "nameShown" "BookingNameShown" NOT NULL DEFAULT 'hostAndWorkspace',
  ADD COLUMN "customName" VARCHAR(80),
  ADD COLUMN "imageShown" "BookingImageShown" NOT NULL DEFAULT 'workspaceLogo',
  ADD COLUMN "image" BYTEA,
  ADD COLUMN "imageType" VARCHAR(32),
  ADD COLUMN "imageKey" VARCHAR(64),
  ADD COLUMN "showDuration" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "showVideo" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "accentColor" VARCHAR(7),
  ADD COLUMN "bookableFrom" VARCHAR(10),
  ADD COLUMN "bookableUntil" VARCHAR(10),
  ADD COLUMN "blockedDates" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "excludedCalendarIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE UNIQUE INDEX "BookingLink_imageKey_key" ON "BookingLink"("imageKey");
