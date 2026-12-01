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

// ── lockout ────────────────────────────────────────────────────────────────────

/** Call BEFORE checking the password: a locked account is not even tried, so the lock cannot be used to test passwords. */
export async function assertAdminNotLocked(userId: string): Promise<void> {
  const sec = await prisma.adminSecurity.findUnique({ where: { userId }, select: { lockedUntil: true } });
  if (sec?.lockedUntil && sec.lockedUntil.getTime() > Date.now()) {
    const minutes = Math.ceil((sec.lockedUntil.getTime() - Date.now()) / 60_000);
    throw makeError(`Conta bloqueada por tentativas demais. Tente de novo em ${minutes} minuto(s).`, 429, "ACCOUNT_LOCKED");
  }
}

export async function recordAdminLoginFailure(userId: string): Promise<void> {
  const row = await prisma.adminSecurity.upsert({
    where: { userId },
    create: { userId, failedLogins: 1 },
    update: { failedLogins: { increment: 1 } },
  });
  if (row.failedLogins >= MAX_FAILURES) {
    await prisma.adminSecurity.update({
      where: { userId },
      data: { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MS) },
    });
  }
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

  if (!claimed) {
    await recordAdminLoginFailure(userId);
    throw makeError("Código inválido ou já usado.", 401, "TOTP_INVALID");
  }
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
  await prisma.adminSecurity.update({ where: { userId }, data: { totpEnabled: true, totpLastStep: step } });
}

/** Recovery: turns 2FA off and forgets the key (run by script with database access; the admin enrols again). */
export async function resetTotp(userId: string): Promise<void> {
  await prisma.adminSecurity.updateMany({
    where: { userId },
    data: { totpEnabled: false, totpSecretEnc: null, totpLastStep: null, failedLogins: 0, lockedUntil: null },
  });
}
