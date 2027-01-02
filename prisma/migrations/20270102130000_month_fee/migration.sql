-- A monthly fee, only for customers we agreed on one with
ALTER TYPE "WalletEntryKind" ADD VALUE 'FEE';
ALTER TABLE "businesses" ADD COLUMN "monthFee" DECIMAL(12,2), ADD COLUMN "feeMonth" TEXT;

-- CreateIndex
CREATE INDEX "wallet_entries_kind_createdAt_idx" ON "wallet_entries"("kind", "createdAt");
