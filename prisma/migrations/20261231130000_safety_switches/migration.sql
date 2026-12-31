-- AlterTable
ALTER TABLE "businesses" ADD COLUMN     "dailyLimit" DECIMAL(12,2),
ADD COLUMN     "spentOn" DATE,
ADD COLUMN     "spentToday" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "stoppedAt" TIMESTAMPTZ(3);

