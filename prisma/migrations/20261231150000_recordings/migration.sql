-- CreateEnum
CREATE TYPE "VoiceStatus" AS ENUM ('WAITING', 'APPROVED', 'REFUSED');

-- CreateTable
CREATE TABLE "voices" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "status" "VoiceStatus" NOT NULL DEFAULT 'WAITING',
    "refusedFor" TEXT,
    "seconds" INTEGER NOT NULL,
    "audio" BYTEA NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMPTZ(3),

    CONSTRAINT "voices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "voices_status_createdAt_idx" ON "voices"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "voices_businessId_name_key" ON "voices"("businessId", "name");

-- AddForeignKey
ALTER TABLE "voices" ADD CONSTRAINT "voices_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

