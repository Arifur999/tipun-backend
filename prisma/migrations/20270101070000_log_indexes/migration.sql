-- CreateIndex
CREATE INDEX "activity_logs_createdAt_id_idx" ON "activity_logs"("createdAt", "id");

-- CreateIndex
CREATE INDEX "activity_logs_action_createdAt_idx" ON "activity_logs"("action", "createdAt");
