-- AlterTable
ALTER TABLE "businesses" ADD COLUMN     "lowBalance" DECIMAL(12,2) DEFAULT 100,
ADD COLUMN     "lowTold" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "platform" ADD COLUMN     "told" JSONB,
ADD COLUMN     "toldAt" TIMESTAMPTZ(3);
