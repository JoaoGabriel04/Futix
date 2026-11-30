-- AlterTable
ALTER TABLE "User" ADD COLUMN     "isAdmin" BOOLEAN NOT NULL DEFAULT false;

-- Exactly one administrator account can exist (Prisma cannot express partial indexes in the schema).
CREATE UNIQUE INDEX "User_single_admin" ON "User"("isAdmin") WHERE "isAdmin" = true;
