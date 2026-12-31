-- AlterEnum
ALTER TYPE "PaidService" ADD VALUE 'BRAND_SMS' BEFORE 'CALL_MINUTE';

-- AlterTable
ALTER TABLE "businesses" ADD COLUMN "brandPrice" DECIMAL(12,2),
ADD COLUMN "callPrice" DECIMAL(12,2),
ADD COLUMN "senderName" TEXT;

-- AlterTable
ALTER TABLE "campaigns" ADD COLUMN "sender" TEXT;

-- AlterTable
ALTER TABLE "sms" ADD COLUMN "sender" TEXT;
