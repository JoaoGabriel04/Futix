import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    adminSecurity: { findUnique: vi.fn(), upsert: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  },
}));
vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../../env.js", () => ({ env: { JWT_SECRET: "test-secret-key-that-is-long-enough-for-validation" } }));

import { encryptSecret } from "../../lib/secretBox.js";
import { base32Encode, totpAt } from "../../lib/totp.js";
import {
  assertAdminNotLocked, beginTotpSetup, enableTotp, getTwoFactorState, recordAdminLoginFailure,
  recordAdminLoginSuccess, requireAdminSecondFactor, resetTotp,
} from "./adminSecurity.js";

const SECRET = base32Encode(Buffer.from("12345678901234567890"));
const step = () => Math.floor(Date.now() / 1000 / 30);
const code = (s = step()) => totpAt(SECRET, s);
const enrolled = (o: Record<string, unknown> = {}) => ({
  userId: "adm", totpEnabled: true, totpSecretEnc: encryptSecret(SECRET), totpLastStep: null, failedLogins: 0, lockedUntil: null, ...o,
});

beforeEach(() => {
  vi.resetAllMocks();
  prismaMock.adminSecurity.updateMany.mockResolvedValue({ count: 1 });
});

describe("lockout after repeated failures", () => {
  it("a locked account is refused with 429 ACCOUNT_LOCKED before anything is checked", async () => {
    prismaMock.adminSecurity.findUnique.mockResolvedValue({ lockedUntil: new Date(Date.now() + 5 * 60_000) });
    await expect(assertAdminNotLocked("adm")).rejects.toMatchObject({ status: 429, code: "ACCOUNT_LOCKED" });
  });

  it("an expired lock, no record, or no lock lets it through", async () => {
    prismaMock.adminSecurity.findUnique.mockResolvedValueOnce({ lockedUntil: new Date(Date.now() - 1000) });
    await expect(assertAdminNotLocked("adm")).resolves.toBeUndefined();
    prismaMock.adminSecurity.findUnique.mockResolvedValueOnce(null);
    await expect(assertAdminNotLocked("adm")).resolves.toBeUndefined();
  });

  it("the 5th failure locks the account for 15 minutes and resets the counter", async () => {
    prismaMock.adminSecurity.upsert.mockResolvedValue({ failedLogins: 5 });
    await recordAdminLoginFailure("adm");
    const data = prismaMock.adminSecurity.update.mock.calls[0]![0].data;
    expect(data.failedLogins).toBe(0);
    const ms = data.lockedUntil.getTime() - Date.now();
    expect(ms).toBeGreaterThan(14 * 60_000);
    expect(ms).toBeLessThanOrEqual(15 * 60_000);
  });

  it("fewer than 5 failures only count", async () => {
    prismaMock.adminSecurity.upsert.mockResolvedValue({ failedLogins: 4 });
    await recordAdminLoginFailure("adm");
    expect(prismaMock.adminSecurity.update).not.toHaveBeenCalled();
  });

  it("a success clears the counter and any lock", async () => {
    await recordAdminLoginSuccess("adm");
    expect(prismaMock.adminSecurity.updateMany.mock.calls[0]![0]).toMatchObject({ data: { failedLogins: 0, lockedUntil: null } });
  });
});

describe("requireAdminSecondFactor (at login)", () => {
  it("not enrolled yet: passes (the panel itself forces enrolment)", async () => {
    prismaMock.adminSecurity.findUnique.mockResolvedValue(null);
    await expect(requireAdminSecondFactor("adm", undefined)).resolves.toBeUndefined();
    prismaMock.adminSecurity.findUnique.mockResolvedValue(enrolled({ totpEnabled: false }));
    await expect(requireAdminSecondFactor("adm", undefined)).resolves.toBeUndefined();
  });

  it("enrolled and no code given: 401 TOTP_REQUIRED, and it is NOT counted as a failed attempt", async () => {
    prismaMock.adminSecurity.findUnique.mockResolvedValue(enrolled());
    await expect(requireAdminSecondFactor("adm", undefined)).rejects.toMatchObject({ status: 401, code: "TOTP_REQUIRED" });
    expect(prismaMock.adminSecurity.upsert).not.toHaveBeenCalled();
  });

  it("a wrong code: 401 TOTP_INVALID and counts as a failed attempt", async () => {
    prismaMock.adminSecurity.findUnique.mockResolvedValue(enrolled());
    prismaMock.adminSecurity.upsert.mockResolvedValue({ failedLogins: 1 });
    await expect(requireAdminSecondFactor("adm", "000000")).rejects.toMatchObject({ status: 401, code: "TOTP_INVALID" });
    expect(prismaMock.adminSecurity.upsert).toHaveBeenCalled();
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
    prismaMock.adminSecurity.upsert.mockResolvedValue({ failedLogins: 1 });
    await expect(requireAdminSecondFactor("adm", code())).rejects.toMatchObject({ code: "TOTP_INVALID" });
  });

  it("two simultaneous logins with the same code: the second loses the conditional update and is refused", async () => {
    prismaMock.adminSecurity.findUnique.mockResolvedValue(enrolled());
    prismaMock.adminSecurity.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.adminSecurity.upsert.mockResolvedValue({ failedLogins: 1 });
    await expect(requireAdminSecondFactor("adm", code())).rejects.toMatchObject({ code: "TOTP_INVALID" });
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

  it("enable needs a correct code from the app; then it is on and the step is recorded", async () => {
    prismaMock.adminSecurity.findUnique.mockResolvedValue(enrolled({ totpEnabled: false }));
    await enableTotp("adm", code());
    expect(prismaMock.adminSecurity.update.mock.calls[0]![0].data).toMatchObject({ totpEnabled: true, totpLastStep: step() });
  });

  it("enable with a wrong code is refused and stays off", async () => {
    prismaMock.adminSecurity.findUnique.mockResolvedValue(enrolled({ totpEnabled: false }));
    await expect(enableTotp("adm", "000000")).rejects.toMatchObject({ status: 400, code: "TOTP_INVALID" });
    expect(prismaMock.adminSecurity.update).not.toHaveBeenCalled();
  });

  it("enable without a prior setup is refused", async () => {
    prismaMock.adminSecurity.findUnique.mockResolvedValue(null);
    await expect(enableTotp("adm", "123456")).rejects.toMatchObject({ code: "TOTP_NOT_STARTED" });
  });

  it("reset clears the key and turns 2FA off (used by the recovery script)", async () => {
    await resetTotp("adm");
    expect(prismaMock.adminSecurity.updateMany.mock.calls[0]![0].data).toMatchObject({ totpEnabled: false, totpSecretEnc: null, totpLastStep: null });
  });

  it("getTwoFactorState reports whether 2FA is on", async () => {
    prismaMock.adminSecurity.findUnique.mockResolvedValueOnce(enrolled());
    await expect(getTwoFactorState("adm")).resolves.toBe(true);
    prismaMock.adminSecurity.findUnique.mockResolvedValueOnce(null);
    await expect(getTwoFactorState("adm")).resolves.toBe(false);
  });
});
