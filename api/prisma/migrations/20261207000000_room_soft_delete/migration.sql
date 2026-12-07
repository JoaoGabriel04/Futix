-- Deleting a finished room now only hides it, so the community statistics survive.
ALTER TABLE "Room" ADD COLUMN "deletedAt" TIMESTAMP(3);
