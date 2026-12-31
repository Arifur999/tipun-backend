-- CreateEnum
CREATE TYPE "PaidService" AS ENUM ('SMS', 'CALL_MINUTE');

-- AlterEnum
ALTER TYPE "CampaignStatus" ADD VALUE 'REVIEW';

-- DropForeignKey
ALTER TABLE "activity_logs" DROP CONSTRAINT "activity_logs_businessId_fkey";

-- DropForeignKey
ALTER TABLE "activity_logs" DROP CONSTRAINT "activity_logs_userId_fkey";

-- AlterTable
ALTER TABLE "activity_logs" ADD COLUMN     "note" TEXT;

-- AlterTable
ALTER TABLE "businesses" ADD COLUMN     "knownLinks" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "smsPrice" DECIMAL(12,2),
ADD COLUMN     "suspendedAt" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "campaigns" ADD COLUMN     "doubts" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "refusedFor" TEXT;

-- AlterTable
ALTER TABLE "sms" ADD COLUMN     "cost" DECIMAL(12,4) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "prices" (
    "id" UUID NOT NULL,
    "service" "PaidService" NOT NULL,
    "sell" DECIMAL(12,2) NOT NULL,
    "buy" DECIMAL(12,4) NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "stoppedAt" TIMESTAMPTZ(3),
    "rulesOff" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "platform_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "prices_service_startsAt_idx" ON "prices"("service", "startsAt");

-- AddForeignKey
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- There is one row of switches, never a second
ALTER TABLE "platform" ADD CONSTRAINT "platform_one_row" CHECK (id = 1);

-- A price below zero would give money away
ALTER TABLE "prices" ADD CONSTRAINT "prices_not_negative" CHECK (sell >= 0 AND buy >= 0);
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_sms_price_not_negative" CHECK ("smsPrice" >= 0);

-- Nobody can tidy up what they did, not even through our own code
CREATE TRIGGER activity_logs_only_added BEFORE UPDATE OR DELETE ON "activity_logs"
  FOR EACH ROW EXECUTE FUNCTION refuse_change();
