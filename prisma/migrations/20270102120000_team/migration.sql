-- Whoever is not the owner may send only when the owner says so
ALTER TABLE "business_members" ADD COLUMN "maySend" BOOLEAN NOT NULL DEFAULT false;
UPDATE "business_members" SET "maySend" = true WHERE "role" = 'OWNER';

-- CreateTable
CREATE TABLE "team_invites" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "maySend" BOOLEAN NOT NULL,
    "tokenHash" TEXT,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "team_invites_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "team_invites_tokenHash_key" ON "team_invites"("tokenHash");

-- CreateIndex
CREATE INDEX "team_invites_expiresAt_idx" ON "team_invites"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "team_invites_businessId_phone_key" ON "team_invites"("businessId", "phone");

-- AddForeignKey
ALTER TABLE "team_invites" ADD CONSTRAINT "team_invites_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
