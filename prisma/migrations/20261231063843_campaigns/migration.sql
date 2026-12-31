-- CreateEnum
CREATE TYPE "CampaignStatus" AS ENUM ('DRAFT', 'ACTIVE', 'PAUSED', 'FINISHED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SmsStatus" AS ENUM ('QUEUED', 'SENDING', 'SENT', 'REFUSED', 'STOPPED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SmsReply" AS ENUM ('CONFIRMED', 'CANCELLED');

-- AlterTable
ALTER TABLE "stopped_numbers" ADD COLUMN     "byThemself" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "campaigns" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "userId" UUID,
    "listId" UUID,
    "name" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "status" "CampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "startAt" TIMESTAMPTZ(3),
    "people" INTEGER NOT NULL DEFAULT 0,
    "held" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "spent" DECIMAL(12,2),
    "settledAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sms" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "campaignId" UUID,
    "phone" TEXT NOT NULL,
    "name" TEXT,
    "text" TEXT NOT NULL,
    "parts" INTEGER NOT NULL,
    "price" DECIMAL(12,2) NOT NULL,
    "status" "SmsStatus" NOT NULL DEFAULT 'QUEUED',
    "supplierRef" TEXT,
    "problem" TEXT,
    "claimedAt" TIMESTAMPTZ(3),
    "sentAt" TIMESTAMPTZ(3),
    "linkCode" TEXT,
    "reply" "SmsReply",
    "repliedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sms_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "campaigns_businessId_createdAt_idx" ON "campaigns"("businessId", "createdAt");

-- CreateIndex
CREATE INDEX "campaigns_status_startAt_idx" ON "campaigns"("status", "startAt");

-- CreateIndex
CREATE UNIQUE INDEX "sms_linkCode_key" ON "sms"("linkCode");

-- CreateIndex
CREATE INDEX "sms_campaignId_status_idx" ON "sms"("campaignId", "status");

-- CreateIndex
CREATE INDEX "sms_businessId_createdAt_idx" ON "sms"("businessId", "createdAt");

-- CreateIndex
CREATE INDEX "sms_status_claimedAt_idx" ON "sms"("status", "claimedAt");

-- AddForeignKey
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_listId_fkey" FOREIGN KEY ("listId") REFERENCES "contact_lists"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sms" ADD CONSTRAINT "sms_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sms" ADD CONSTRAINT "sms_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
