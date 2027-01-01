-- CreateIndex
CREATE INDEX "calls_phone_claimedAt_idx" ON "calls"("phone", "claimedAt");

-- CreateIndex
CREATE INDEX "sms_phone_claimedAt_idx" ON "sms"("phone", "claimedAt");
