-- CreateIndex
CREATE INDEX "calls_businessId_claimedAt_idx" ON "calls"("businessId", "claimedAt");

-- CreateIndex
CREATE INDEX "sms_businessId_claimedAt_idx" ON "sms"("businessId", "claimedAt");

-- CreateIndex
CREATE INDEX "sms_businessId_repliedAt_idx" ON "sms"("businessId", "repliedAt");
