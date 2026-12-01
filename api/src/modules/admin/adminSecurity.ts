import { prisma } from "../../lib/prisma.js";
import { decryptSecret, encryptSecret } from "../../lib/secretBox.js";
import { generateSecret, otpauthUri, verifyTotp } from "../../lib/totp.js";

// Security state of the administrator account, kept in its own table (never on User, so no query that
// returns a user can ever carry the 2FA key): login lockout and two-factor authentication.

const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;

function makeError(message: string, status: number, code: string): Error & { status: number; code: string } {
  const e = new Error(message) as Error & { status: number; code: string };
  e.status = status;
  e.code = code;
  return e;
}

// ── lockout (second-factor guesses only) ───────────────────────────────────────
//
// A six-digit code has only a million values, so guesses must be limited. The limit applies to attempts
// that already know the password: counting wrong PASSWORDS would let anybody lock the admin out (and
// the lock would reveal which e-mail is the admin's), and password guessing is already slowed by the
// login limiter and bcrypt. Each attempt is claimed with one atomic statement BEFORE the code is
// checked, so a burst of parallel requests cannot all slip under the limit.

/**
 * Claims one attempt. Returns the attempt number, or null when the account is locked. The counter
 * restarts at 1 when the previous attempt is older than the window, so failures spread over weeks
 * never add up to a lock.
 */
async function claimSecondFactorAttempt(userId: string): Promise<number | null> {
  const rows = await prisma.$queryRaw<{ failedLogins: number }[]>`
    INSERT INTO "AdminSecurity" ("userId", "failedLogins", "lastFailedAt", "updatedAt")
    VALUES (${userId}, 1, now(), now())
    ON CONFLICT ("userId") DO UPDATE SET
      "failedLogins" = CASE
        WHEN "AdminSecurity"."lastFailedAt" IS NULL OR "AdminSecurity"."lastFailedAt" < now() - interval '15 minutes' THEN 1
        ELSE "AdminSecurity"."failedLogins" + 1
      END,
      "lastFailedAt" = now(),
      "updatedAt" = now()
    WHERE "AdminSecurity"."lockedUntil" IS NULL OR "AdminSecurity"."lockedUntil" <= now()
    RETURNING "failedLogins"
  `;
  return rows[0]?.failedLogins ?? null;
}

function lockedError(): Error & { status: number; code: string } {
  return makeError("Conta bloqueada por tentativas demais. Tente de novo em alguns minutos.", 429, "ACCOUNT_LOCKED");
}

export async function recordAdminLoginSuccess(userId: string): Promise<void> {
  await prisma.adminSecurity.updateMany({ where: { userId }, data: { failedLogins: 0, lockedUntil: null } });
}

// ── two-factor authentication ──────────────────────────────────────────────────

export async function getTwoFactorState(userId: string): Promise<boolean> {
  const sec = await prisma.adminSecurity.findUnique({ where: { userId }, select: { totpEnabled: true } });
  return sec?.totpEnabled === true;
}

/**
 * Second step of the admin login. Not enrolled yet: passes (the panel then forces enrolment before
 * showing anything). Enrolled: a valid code is required. A missing code is not an attempt; a wrong or
 * replayed one is, and counts toward the lockout.
 */
export async function requireAdminSecondFactor(userId: string, code: string | undefined): Promise<void> {
  const sec = await prisma.adminSecurity.findUnique({ where: { userId } });
  if (!sec?.totpEnabled || !sec.totpSecretEnc) return;
  if (!code) throw makeError("Informe o código do aplicativo autenticador.", 401, "TOTP_REQUIRED");

  const attempt = await claimSecondFactorAttempt(userId);
  if (attempt === null) throw lockedError();
  if (attempt > MAX_FAILURES) {
    await prisma.adminSecurity.update({ where: { userId }, data: { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MS) } });
    throw lockedError();
  }

  const step = verifyTotp(decryptSecret(sec.totpSecretEnc), code, { lastStep: sec.totpLastStep });
  // The conditional update claims the step atomically: of two logins with the same code only one wins
  const claimed =
    step === null
      ? false
      : (
          await prisma.adminSecurity.updateMany({
            where: { userId, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] },
            data: { totpLastStep: step },
          })
        ).count === 1;

  if (!claimed) throw makeError("Código inválido ou já usado.", 401, "TOTP_INVALID");
}

export async function beginTotpSetup(userId: string, account: string): Promise<{ secret: string; otpauthUri: string }> {
  const existing = await prisma.adminSecurity.findUnique({ where: { userId }, select: { totpEnabled: true } });
  if (existing?.totpEnabled) {
    throw makeError("A verificação em duas etapas já está ativa.", 409, "TOTP_ALREADY_ENABLED");
  }
  const secret = generateSecret();
  const enc = encryptSecret(secret);
  await prisma.adminSecurity.upsert({
    where: { userId },
    create: { userId, totpSecretEnc: enc, totpEnabled: false },
    update: { totpSecretEnc: enc, totpEnabled: false, totpLastStep: null },
  });
  return { secret, otpauthUri: otpauthUri(secret, account) };
}

export async function enableTotp(userId: string, code: string): Promise<void> {
  const sec = await prisma.adminSecurity.findUnique({ where: { userId } });
  if (!sec?.totpSecretEnc || sec.totpEnabled) {
    throw makeError("Comece a configuração de novo.", 400, "TOTP_NOT_STARTED");
  }
  const step = verifyTotp(decryptSecret(sec.totpSecretEnc), code, {});
  if (step === null) throw makeError("Código inválido. Confira o aplicativo e tente de novo.", 400, "TOTP_INVALID");
  // Turning 2FA on ends every session that exists: one opened with the password alone (or stolen)
  // before enrolment must not keep working. The admin signs in again, now with the code.
  await prisma.$transaction([
    prisma.adminSecurity.update({ where: { userId }, data: { totpEnabled: true, totpLastStep: step } }),
    prisma.user.update({ where: { id: userId }, data: { sessionVersion: { increment: 1 } } }),
  ]);
}

/** Recovery: turns 2FA off and forgets the key (run by script with database access; the admin enrols again). */
export async function resetTotp(userId: string): Promise<void> {
  await prisma.$transaction([
    prisma.adminSecurity.updateMany({
      where: { userId },
      data: { totpEnabled: false, totpSecretEnc: null, totpLastStep: null, failedLogins: 0, lockedUntil: null },
    }),
    prisma.user.update({ where: { id: userId }, data: { sessionVersion: { increment: 1 } } }),
  ]);
}
