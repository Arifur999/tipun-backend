-- AlterTable
ALTER TABLE "recharges" ADD COLUMN     "checkedAt" TIMESTAMPTZ(3),
ADD COLUMN     "paidAmount" DECIMAL(12,2);
