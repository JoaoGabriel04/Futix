import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  prisma: { user: { findFirst: vi.fn() } },
  loginWithEmail: vi.fn(),
  assertAdminNotLocked: vi.fn(),
  recordAdminLoginFailure: vi.fn(),
  recordAdminLoginSuccess: vi.fn(),
  requireAdminSecondFactor: vi.fn(),
}));
vi.mock("../../lib/prisma.js", () => ({ prisma: m.prisma }));
vi.mock("../auth/auth.service.js", () => ({ loginWithEmail: m.loginWithEmail }));
vi.mock("./adminSecurity.js", () => ({
  assertAdminNotLocked: m.assertAdminNotLocked,
  recordAdminLoginFailure: m.recordAdminLoginFailure,
  recordAdminLoginSuccess: m.recordAdminLoginSuccess,
  requireAdminSecondFactor: m.requireAdminSecondFactor,
}));

import { loginWithSecondFactor } from "./adminLogin.js";

const invalid = () => Object.assign(new Error("E-mail ou senha incorretos"), { code: "INVALID_CREDENTIALS", status: 401 });

beforeEach(() => {
  vi.resetAllMocks();
  m.prisma.user.findFirst.mockResolvedValue(null); // not an admin by default
  m.loginWithEmail.mockResolvedValue({ id: "u1", isAdmin: false });
});

describe("loginWithSecondFactor", () => {
  it("a normal player: plain e-mail + password, none of the admin machinery is touched", async () => {
    await expect(loginWithSecondFactor("a@b.com", "pw", undefined)).resolves.toMatchObject({ id: "u1" });
    expect(m.assertAdminNotLocked).not.toHaveBeenCalled();
    expect(m.requireAdminSecondFactor).not.toHaveBeenCalled();
    expect(m.recordAdminLoginFailure).not.toHaveBeenCalled();
  });

  it("a wrong password of a normal player is never counted (no lockout against ordinary accounts)", async () => {
    m.loginWithEmail.mockRejectedValue(invalid());
    await expect(loginWithSecondFactor("a@b.com", "x", undefined)).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    expect(m.recordAdminLoginFailure).not.toHaveBeenCalled();
  });

  describe("the admin account", () => {
    beforeEach(() => {
      m.prisma.user.findFirst.mockResolvedValue({ id: "adm" });
      m.loginWithEmail.mockResolvedValue({ id: "adm", isAdmin: true });
    });

    it("looks the account up case-insensitively and checks the lock BEFORE the password", async () => {
      m.assertAdminNotLocked.mockRejectedValue(Object.assign(new Error("lock"), { code: "ACCOUNT_LOCKED", status: 429 }));
      await expect(loginWithSecondFactor("Master@Futix.com", "pw", undefined)).rejects.toMatchObject({ code: "ACCOUNT_LOCKED" });
      expect(m.loginWithEmail).not.toHaveBeenCalled();
      expect(m.prisma.user.findFirst.mock.calls[0]![0].where).toMatchObject({ isAdmin: true, email: { mode: "insensitive" } });
    });

    it("a wrong password is recorded as a failed attempt and the same generic error is returned", async () => {
      m.loginWithEmail.mockRejectedValue(invalid());
      await expect(loginWithSecondFactor("master@futix.com", "x", undefined)).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
      expect(m.recordAdminLoginFailure).toHaveBeenCalledWith("adm");
    });

    it("correct password, then the second factor decides: a missing or wrong code stops the login and records no success", async () => {
      m.requireAdminSecondFactor.mockRejectedValue(Object.assign(new Error("code"), { code: "TOTP_REQUIRED", status: 401 }));
      await expect(loginWithSecondFactor("master@futix.com", "pw", undefined)).rejects.toMatchObject({ code: "TOTP_REQUIRED" });
      expect(m.recordAdminLoginSuccess).not.toHaveBeenCalled();
    });

    it("everything right: signs in, passes the code to the second factor and clears the failure counter", async () => {
      await expect(loginWithSecondFactor("master@futix.com", "pw", "123456")).resolves.toMatchObject({ id: "adm" });
      expect(m.requireAdminSecondFactor).toHaveBeenCalledWith("adm", "123456");
      expect(m.recordAdminLoginSuccess).toHaveBeenCalledWith("adm");
    });
  });
});
