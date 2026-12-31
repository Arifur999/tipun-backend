-- CreateEnum
CREATE TYPE "CallStatus" AS ENUM ('QUEUED', 'CALLING', 'ANSWERED', 'MISSED', 'REFUSED', 'NOT_NEEDED', 'STOPPED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "SmsReply" ADD VALUE 'CALL_ME';

-- AlterTable
ALTER TABLE "campaigns" ADD COLUMN     "callAfter" INTEGER,
ADD COLUMN     "voiceId" UUID;

-- CreateTable
CREATE TABLE "calls" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "campaignId" UUID,
    "smsId" UUID,
    "apiKeyId" UUID,
    "onceKey" TEXT,
    "isTest" BOOLEAN NOT NULL DEFAULT false,
    "voiceId" UUID,
    "phone" TEXT NOT NULL,
    "keys" JSONB,
    "pressed" TEXT,
    "seconds" INTEGER,
    "price" DECIMAL(12,2) NOT NULL,
    "cost" DECIMAL(12,4) NOT NULL DEFAULT 0,
    "status" "CallStatus" NOT NULL DEFAULT 'QUEUED',
    "callAt" TIMESTAMPTZ(3),
    "supplierRef" TEXT,
    "problem" TEXT,
    "claimedAt" TIMESTAMPTZ(3),
    "endedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "calls_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "calls_smsId_key" ON "calls"("smsId");

-- CreateIndex
CREATE INDEX "calls_campaignId_status_callAt_idx" ON "calls"("campaignId", "status", "callAt");

-- CreateIndex
CREATE INDEX "calls_businessId_createdAt_idx" ON "calls"("businessId", "createdAt");

-- CreateIndex
CREATE INDEX "calls_status_claimedAt_idx" ON "calls"("status", "claimedAt");

-- CreateIndex
CREATE INDEX "calls_voiceId_idx" ON "calls"("voiceId");

-- CreateIndex
CREATE UNIQUE INDEX "calls_apiKeyId_onceKey_key" ON "calls"("apiKeyId", "onceKey");

-- CreateIndex
CREATE INDEX "campaigns_voiceId_idx" ON "campaigns"("voiceId");

-- AddForeignKey
ALTER TABLE "calls" ADD CONSTRAINT "calls_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calls" ADD CONSTRAINT "calls_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calls" ADD CONSTRAINT "calls_smsId_fkey" FOREIGN KEY ("smsId") REFERENCES "sms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calls" ADD CONSTRAINT "calls_apiKeyId_fkey" FOREIGN KEY ("apiKeyId") REFERENCES "api_keys"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calls" ADD CONSTRAINT "calls_voiceId_fkey" FOREIGN KEY ("voiceId") REFERENCES "voices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_voiceId_fkey" FOREIGN KEY ("voiceId") REFERENCES "voices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

