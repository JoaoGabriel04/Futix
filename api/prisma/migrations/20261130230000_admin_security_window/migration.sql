-- Time of the last second-factor attempt: the failure counter decays after the lockout window.
ALTER TABLE "AdminSecurity" ADD COLUMN "lastFailedAt" TIMESTAMP(3);
