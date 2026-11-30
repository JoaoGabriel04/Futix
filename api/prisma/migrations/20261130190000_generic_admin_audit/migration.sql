-- Generalise the admin audit log: it described only community actions (communityId/communityName).
-- Rename instead of drop/add so the history already recorded is kept.
ALTER TABLE "AdminAuditLog" RENAME COLUMN "communityId" TO "targetId";
ALTER TABLE "AdminAuditLog" RENAME COLUMN "communityName" TO "targetLabel";
ALTER TABLE "AdminAuditLog" ADD COLUMN "targetType" TEXT NOT NULL DEFAULT 'COMMUNITY';
ALTER TABLE "AdminAuditLog" ADD COLUMN "metadata" JSONB;
CREATE INDEX "AdminAuditLog_targetType_targetId_idx" ON "AdminAuditLog"("targetType", "targetId");
