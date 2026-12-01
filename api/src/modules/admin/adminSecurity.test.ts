import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock } = vi.hoisted(() => {
  const prismaMock = {
    adminSecurity: { findUnique: vi.fn(), upsert: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    user: { update: vi.fn() },
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
  };
  // array form: run the operations (they are already promises)
  prismaMock.$transaction.mockImplementation(async (ops: Promise<unknown>[]) => Promise.all(ops));
  return { prismaMock };
});
vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../../env.js", () => ({ env: { JWT_SECRET: "test-secret-key-that-is-long-enough-for-validation" } }));

import { encryptSecret } from "../../lib/secretBox.js";
import { base32Encode, totpAt } from "../../lib/totp.js";
import {
  beginTotpSetup, enableTotp, getTwoFactorState, recordAdminLoginSuccess, requireAdminSecondFactor, resetTotp,
} from "./adminSecurity.js";

const SECRET = base32Encode(Buffer.from("12345678901234567890"));
const step = () => Math.floor(Date.now() / 1000 / 30);
const code = (s = step()) => totpAt(SECRET, s);
const enrolled = (o: Record<string, unknown> = {}) => ({
  userId: "adm", totpEnabled: true, totpSecretEnc: encryptSecret(SECRET), totpLastStep: null, failedLogins: 0, lockedUntil: null, ...o,
});
/** The atomic claim answers with the new attempt counter, or with no row when the account is locked */
const claim = (failedLogins: number | null) => prismaMock.$queryRaw.mockResolvedValue(failedLogins === null ? [] : [{ failedLogins }]);

beforeEach(() => {
  vi.resetAllMocks();
  prismaMock.$transaction.mockImplementation(async (ops: Promise<unknown>[]) => Promise.all(ops));
  prismaMock.adminSecurity.updateMany.mockResolvedValue({ count: 1 });
  claim(1);
});

describe("requireAdminSecondFactor (at login, after the password was right)", () => {
  it("not enrolled yet: passes without touching the counter (the panel itself forces enrolment)", async () => {
    prismaMock.adminSecurity.findUnique.mockResolvedValue(null);
    await expect(requireAdminSecondFactor("adm", undefined)).resolves.toBeUndefined();
    prismaMock.adminSecurity.findUnique.mockResolvedValue(enrolled({ totpEnabled: false }));
    await expect(requireAdminSecondFactor("adm", "123456")).resolves.toBeUndefined();
    expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
  });

  it("enrolled and no code given: 401 TOTP_REQUIRED, and nothing is counted", async () => {
    prismaMock.adminSecurity.findUnique.mockResolvedValue(enrolled());
    await expect(requireAdminSecondFactor("adm", undefined)).rejects.toMatchObject({ status: 401, code: "TOTP_REQUIRED" });
    expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
  });

  it("the attempt is claimed ATOMICALLY before the code is checked (a burst of parallel guesses cannot all pass)", async () => {
    prismaMock.adminSecurity.findUnique.mockResolvedValue(enrolled());
    await requireAdminSecondFactor("adm", code());
    expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(1);
    const sql = (prismaMock.$queryRaw.mock.calls[0]![0] as TemplateStringsArray).join("?");
    expect(sql).toContain("INSERT INTO \"AdminSecurity\"");
    expect(sql).toContain("ON CONFLICT");
    expect(sql).toContain("\"lockedUntil\" IS NULL OR");
    expect(sql).toContain("RETURNING");
    // the claim happens before the step is recorded
    expect(prismaMock.$queryRaw.mock.invocationCallOrder[0]!).toBeLessThan(prismaMock.adminSecurity.updateMany.mock.invocationCallOrder[0]!);
  });

  it("an account that is locked (the claim returns no row) answers 429 ACCOUNT_LOCKED and the code is never checked", async () => {
    prismaMock.adminSecurity.findUnique.mockResolvedValue(enrolled());
    claim(null);
    await expect(requireAdminSecondFactor("adm", code())).rejects.toMatchObject({ status: 429, code: "ACCOUNT_LOCKED" });
    expect(prismaMock.adminSecurity.updateMany).not.toHaveBeenCalled();
  });

  it("the attempt that goes over 5 locks the account for 15 minutes and is refused", async () => {
    prismaMock.adminSecurity.findUnique.mockResolvedValue(enrolled());
    claim(6);
    await expect(requireAdminSecondFactor("adm", code())).rejects.toMatchObject({ status: 429, code: "ACCOUNT_LOCKED" });
    const data = prismaMock.adminSecurity.update.mock.calls[0]![0].data;
    expect(data.failedLogins).toBe(0);
    const ms = data.lockedUntil.getTime() - Date.now();
    expect(ms).toBeGreaterThan(14 * 60_000);
    expect(ms).toBeLessThanOrEqual(15 * 60_000);
  });

  it("the 5th attempt is still allowed", async () => {
    prismaMock.adminSecurity.findUnique.mockResolvedValue(enrolled());
    claim(5);
    await expect(requireAdminSecondFactor("adm", code())).resolves.toBeUndefined();
  });

  it("a wrong code: 401 TOTP_INVALID (it already counted when it was claimed)", async () => {
    prismaMock.adminSecurity.findUnique.mockResolvedValue(enrolled());
    await expect(requireAdminSecondFactor("adm", "000000")).rejects.toMatchObject({ status: 401, code: "TOTP_INVALID" });
  });

  it("the right code passes and records its step (conditionally, so it cannot be replayed)", async () => {
    prismaMock.adminSecurity.findUnique.mockResolvedValue(enrolled());
    await expect(requireAdminSecondFactor("adm", code())).resolves.toBeUndefined();
    const call = prismaMock.adminSecurity.updateMany.mock.calls[0]![0];
    expect(call.data.totpLastStep).toBe(step());
    expect(call.where.OR).toEqual([{ totpLastStep: null }, { totpLastStep: { lt: step() } }]);
  });

  it("a code whose step was already used is refused", async () => {
    prismaMock.adminSecurity.findUnique.mockResolvedValue(enrolled({ totpLastStep: step() }));
    await expect(requireAdminSecondFactor("adm", code())).rejects.toMatchObject({ code: "TOTP_INVALID" });
  });

  it("two simultaneous logins with the same code: the second loses the conditional update and is refused", async () => {
    prismaMock.adminSecurity.findUnique.mockResolvedValue(enrolled());
    prismaMock.adminSecurity.updateMany.mockResolvedValue({ count: 0 });
    await expect(requireAdminSecondFactor("adm", code())).rejects.toMatchObject({ code: "TOTP_INVALID" });
  });

  it("a full success clears the counter and any lock", async () => {
    await recordAdminLoginSuccess("adm");
    expect(prismaMock.adminSecurity.updateMany.mock.calls[0]![0]).toMatchObject({ data: { failedLogins: 0, lockedUntil: null } });
  });
});

describe("the failure counter decays", () => {
  it("the claim restarts the counter at 1 when the last failure is older than the 15-minute window", async () => {
    prismaMock.adminSecurity.findUnique.mockResolvedValue(enrolled());
    await requireAdminSecondFactor("adm", code());
    const sql = (prismaMock.$queryRaw.mock.calls[0]![0] as TemplateStringsArray).join("?");
    expect(sql).toMatch(/lastFailedAt.*< now\(\) - interval '15 minutes'/s);
    expect(sql).toContain("THEN 1");
  });
});

describe("enrolment", () => {
  it("setup stores the secret ENCRYPTED, not enabled yet, and returns the key and the otpauth URI", async () => {
    prismaMock.adminSecurity.findUnique.mockResolvedValue(null);
    const r = await beginTotpSetup("adm", "admin@futix.com");
    expect(r.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(r.otpauthUri).toContain(`secret=${r.secret}`);
    const data = prismaMock.adminSecurity.upsert.mock.calls[0]![0].create;
    expect(data).toMatchObject({ userId: "adm", totpEnabled: false });
    expect(data.totpSecretEnc).not.toContain(r.secret);
  });

  it("setup is refused once 2FA is on (it cannot be silently replaced)", async () => {
    prismaMock.adminSecurity.findUnique.mockResolvedValue(enrolled());
    await expect(beginTotpSetup("adm", "a@b.com")).rejects.toMatchObject({ status: 409, code: "TOTP_ALREADY_ENABLED" });
  });

  it("enable needs a correct code; then it is on, the step is recorded and EVERY existing session is ended", async () => {
    prismaMock.adminSecurity.findUnique.mockResolvedValue(enrolled({ totpEnabled: false }));
    await enableTotp("adm", code());
    expect(prismaMock.adminSecurity.update.mock.calls[0]![0].data).toMatchObject({ totpEnabled: true, totpLastStep: step() });
    // a session opened with the password alone, before 2FA, must not survive turning it on
    expect(prismaMock.user.update.mock.calls[0]![0]).toMatchObject({ where: { id: "adm" }, data: { sessionVersion: { increment: 1 } } });
  });

  it("enable with a wrong code is refused, stays off and ends no session", async () => {
    prismaMock.adminSecurity.findUnique.mockResolvedValue(enrolled({ totpEnabled: false }));
    await expect(enableTotp("adm", "000000")).rejects.toMatchObject({ status: 400, code: "TOTP_INVALID" });
    expect(prismaMock.adminSecurity.update).not.toHaveBeenCalled();
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it("enable without a prior setup is refused", async () => {
    prismaMock.adminSecurity.findUnique.mockResolvedValue(null);
    await expect(enableTotp("adm", "123456")).rejects.toMatchObject({ code: "TOTP_NOT_STARTED" });
  });

  it("reset clears the key, turns 2FA off, clears the lock and ends every session (recovery script)", async () => {
    await resetTotp("adm");
    expect(prismaMock.adminSecurity.updateMany.mock.calls[0]![0].data).toMatchObject({ totpEnabled: false, totpSecretEnc: null, totpLastStep: null, failedLogins: 0, lockedUntil: null });
    expect(prismaMock.user.update.mock.calls[0]![0]).toMatchObject({ where: { id: "adm" }, data: { sessionVersion: { increment: 1 } } });
  });

  it("getTwoFactorState reports whether 2FA is on", async () => {
    prismaMock.adminSecurity.findUnique.mockResolvedValueOnce(enrolled());
    await expect(getTwoFactorState("adm")).resolves.toBe(true);
    prismaMock.adminSecurity.findUnique.mockResolvedValueOnce(null);
    await expect(getTwoFactorState("adm")).resolves.toBe(false);
  });
});
