-- Admin moderation: reversible removal (NULL = visible)
ALTER TABLE "Room" ADD COLUMN "removedByAdminAt" TIMESTAMP(3);
ALTER TABLE "Match" ADD COLUMN "removedByAdminAt" TIMESTAMP(3);
ALTER TABLE "Community" ADD COLUMN "removedByAdminAt" TIMESTAMP(3);
