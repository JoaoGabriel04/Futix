import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  prisma: { user: { findFirst: vi.fn() } },
  loginWithEmail: vi.fn(),
  recordAdminLoginSuccess: vi.fn(),
  requireAdminSecondFactor: vi.fn(),
}));
vi.mock("../../lib/prisma.js", () => ({ prisma: m.prisma }));
vi.mock("../auth/auth.service.js", () => ({ loginWithEmail: m.loginWithEmail }));
vi.mock("./adminSecurity.js", () => ({
  recordAdminLoginSuccess: m.recordAdminLoginSuccess,
  requireAdminSecondFactor: m.requireAdminSecondFactor,
}));

import { loginWithSecondFactor } from "./adminLogin.js";

const invalid = () => Object.assign(new Error("E-mail ou senha incorretos"), { code: "INVALID_CREDENTIALS", status: 401 });

beforeEach(() => {
  vi.resetAllMocks();
  m.loginWithEmail.mockResolvedValue({ id: "u1", isAdmin: false });
});

describe("loginWithSecondFactor", () => {
  it("a normal player: plain e-mail + password, none of the admin machinery is touched", async () => {
    await expect(loginWithSecondFactor("a@b.com", "pw", undefined)).resolves.toMatchObject({ id: "u1" });
    expect(m.requireAdminSecondFactor).not.toHaveBeenCalled();
    expect(m.recordAdminLoginSuccess).not.toHaveBeenCalled();
  });

  it("never looks up whether the e-mail is the admin's before the password is checked (no lock or response can reveal it)", async () => {
    m.loginWithEmail.mockRejectedValue(invalid());
    await expect(loginWithSecondFactor("master@futix.com", "x", undefined)).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    expect(m.prisma.user.findFirst).not.toHaveBeenCalled();
    expect(m.requireAdminSecondFactor).not.toHaveBeenCalled();
  });

  it("a wrong password on the admin e-mail is exactly the same generic 401 as for anybody (and is not counted)", async () => {
    m.loginWithEmail.mockRejectedValue(invalid());
    await expect(loginWithSecondFactor("master@futix.com", "x", undefined)).rejects.toMatchObject({ status: 401, code: "INVALID_CREDENTIALS" });
  });

  describe("the admin account, password correct", () => {
    beforeEach(() => m.loginWithEmail.mockResolvedValue({ id: "adm", isAdmin: true }));

    it("the second factor decides: a missing or wrong code stops the login and records no success", async () => {
      m.requireAdminSecondFactor.mockRejectedValue(Object.assign(new Error("code"), { code: "TOTP_REQUIRED", status: 401 }));
      await expect(loginWithSecondFactor("master@futix.com", "pw", undefined)).rejects.toMatchObject({ code: "TOTP_REQUIRED" });
      expect(m.recordAdminLoginSuccess).not.toHaveBeenCalled();
    });

    it("a locked account answers ACCOUNT_LOCKED only here, after the password was right", async () => {
      m.requireAdminSecondFactor.mockRejectedValue(Object.assign(new Error("lock"), { code: "ACCOUNT_LOCKED", status: 429 }));
      await expect(loginWithSecondFactor("master@futix.com", "pw", "123456")).rejects.toMatchObject({ code: "ACCOUNT_LOCKED" });
    });

    it("everything right: signs in, passes the code to the second factor and clears the failure counter", async () => {
      await expect(loginWithSecondFactor("master@futix.com", "pw", "123456")).resolves.toMatchObject({ id: "adm" });
      expect(m.requireAdminSecondFactor).toHaveBeenCalledWith("adm", "123456");
      expect(m.recordAdminLoginSuccess).toHaveBeenCalledWith("adm");
    });
  });
});
