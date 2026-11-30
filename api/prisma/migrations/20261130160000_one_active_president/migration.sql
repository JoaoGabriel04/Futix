-- At most one ACTIVE president per community (Prisma cannot express partial indexes in the schema).
CREATE UNIQUE INDEX "CommunityMember_one_active_president" ON "CommunityMember"("communityId") WHERE "role" = 'PRESIDENT' AND "status" = 'ACTIVE';
