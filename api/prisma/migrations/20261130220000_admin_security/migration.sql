-- Login lockout and two-factor authentication of the administrator account (own table, never on User).
CREATE TABLE "AdminSecurity" (
    "userId" TEXT NOT NULL,
    "totpEnabled" BOOLEAN NOT NULL DEFAULT false,
    "totpSecretEnc" TEXT,
    "totpLastStep" INTEGER,
    "failedLogins" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdminSecurity_pkey" PRIMARY KEY ("userId")
);

ALTER TABLE "AdminSecurity" ADD CONSTRAINT "AdminSecurity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
