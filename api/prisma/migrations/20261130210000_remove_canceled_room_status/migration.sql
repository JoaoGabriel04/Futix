-- A canceled room is deleted, so no room can be CANCELED any more: drop the value from the enum.
-- (Postgres cannot drop an enum value directly: swap in a new type.)
DELETE FROM "Room" WHERE "status" = 'CANCELED';

ALTER TYPE "RoomStatus" RENAME TO "RoomStatus_old";
CREATE TYPE "RoomStatus" AS ENUM ('OPEN', 'LOCKED', 'DRAWN', 'LIVE', 'FINISHED');
ALTER TABLE "Room" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "Room" ALTER COLUMN "status" TYPE "RoomStatus" USING ("status"::text::"RoomStatus");
ALTER TABLE "Room" ALTER COLUMN "status" SET DEFAULT 'OPEN';
DROP TYPE "RoomStatus_old";
