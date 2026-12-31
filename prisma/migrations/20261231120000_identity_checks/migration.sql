-- CreateEnum
CREATE TYPE "AccountLevel" AS ENUM ('STARTER', 'VERIFIED', 'FULL');

-- CreateEnum
CREATE TYPE "KycStep" AS ENUM ('IDENTITY', 'PAPERS');

-- CreateEnum
CREATE TYPE "KycStatus" AS ENUM ('OPEN', 'WAITING', 'APPROVED', 'SENT_BACK');

-- CreateEnum
CREATE TYPE "KycFileKind" AS ENUM ('NID_FRONT', 'NID_BACK', 'SELFIE', 'TRADE_LICENSE', 'TIN', 'LETTER', 'OWNER_NID');

-- AlterTable
ALTER TABLE "businesses" ADD COLUMN     "level" "AccountLevel" NOT NULL DEFAULT 'STARTER';

-- CreateTable
CREATE TABLE "kyc_checks" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "step" "KycStep" NOT NULL,
    "status" "KycStatus" NOT NULL DEFAULT 'OPEN',
    "details" TEXT,
    "nidHash" TEXT,
    "reason" TEXT,
    "submittedAt" TIMESTAMPTZ(3),
    "decidedAt" TIMESTAMPTZ(3),
    "decidedById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "kyc_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kyc_files" (
    "id" UUID NOT NULL,
    "checkId" UUID NOT NULL,
    "kind" "KycFileKind" NOT NULL,
    "type" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kyc_files_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "kyc_checks_status_submittedAt_idx" ON "kyc_checks"("status", "submittedAt");

-- CreateIndex
CREATE INDEX "kyc_checks_nidHash_idx" ON "kyc_checks"("nidHash");

-- CreateIndex
CREATE UNIQUE INDEX "kyc_checks_businessId_step_key" ON "kyc_checks"("businessId", "step");

-- CreateIndex
CREATE UNIQUE INDEX "kyc_files_checkId_kind_key" ON "kyc_files"("checkId", "kind");

-- AddForeignKey
ALTER TABLE "kyc_checks" ADD CONSTRAINT "kyc_checks_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kyc_checks" ADD CONSTRAINT "kyc_checks_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kyc_files" ADD CONSTRAINT "kyc_files_checkId_fkey" FOREIGN KEY ("checkId") REFERENCES "kyc_checks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

