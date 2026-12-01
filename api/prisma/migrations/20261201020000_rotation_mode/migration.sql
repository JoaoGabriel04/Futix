-- How the players are redistributed after each match when every team is complete (set by the organizer).
CREATE TYPE "RotationMode" AS ENUM ('AUTO', 'MANUAL', 'NONE');

ALTER TABLE "Room" ADD COLUMN "rotationMode" "RotationMode" NOT NULL DEFAULT 'AUTO';
ALTER TABLE "Room" ADD COLUMN "rotationSwapCount" INTEGER NOT NULL DEFAULT 2;
