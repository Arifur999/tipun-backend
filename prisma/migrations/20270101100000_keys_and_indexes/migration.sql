-- AlterTable
ALTER TABLE "api_keys" ADD COLUMN     "removedAt" TIMESTAMPTZ(3);

-- CreateIndex
CREATE INDEX "campaigns_settledAt_status_idx" ON "campaigns"("settledAt", "status");

-- CreateIndex
CREATE INDEX "wallet_entries_businessId_kind_idx" ON "wallet_entries"("businessId", "kind");
