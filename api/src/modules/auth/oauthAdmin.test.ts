import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    authIdentity: { findUnique: vi.fn(), create: vi.fn() },
    user: { findFirst: vi.fn(), create: vi.fn() },
  },
}));
vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));

vi.mock("../../env.js", () => ({
  env: { NODE_ENV: "test", JWT_SECRET: "test-secret-key-that-is-long-enough-for-validation", JWT_EXPIRES_IN: "15m", REFRESH_EXPIRES_IN: "30d", WEB_URL: "http://localhost:3000", API_URL: "http://localhost:4000" },
}));
vi.mock("../../lib/jwt.js", () => ({ signAccess: vi.fn(), signRefresh: vi.fn() }));

import { resolveOAuthIdentity } from "./auth.service.js";

beforeEach(() => {
  vi.resetAllMocks();
  prismaMock.authIdentity.findUnique.mockResolvedValue(null);
});

describe("resolveOAuthIdentity vs the admin account", () => {
  it("never links a social login to the admin account, even with the same e-mail", async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: "adm", isAdmin: true, authIdentities: [] });
    await expect(resolveOAuthIdentity("GOOGLE", "g-1", { name: "X", email: "master@futix.com" })).rejects.toMatchObject({
      code: "ADMIN_ACCOUNT_RESTRICTED",
    });
    expect(prismaMock.authIdentity.create).not.toHaveBeenCalled();
  });

  it("a social identity that somehow points to the admin cannot log in either", async () => {
    prismaMock.authIdentity.findUnique.mockResolvedValue({ user: { id: "adm", isAdmin: true } });
    await expect(resolveOAuthIdentity("GOOGLE", "g-1", { name: "X" })).rejects.toMatchObject({ code: "ADMIN_ACCOUNT_RESTRICTED" });
  });
});

describe("resolveOAuthIdentity — no account takeover through a social login", () => {
  it("a social login whose e-mail belongs to an existing account is REFUSED, and nothing is linked or created", async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: "victim", isAdmin: false, email: "vitima@x.com", authIdentities: [] });
    await expect(resolveOAuthIdentity("GOOGLE", "attacker-g", { name: "Atacante", email: "vitima@x.com" })).rejects.toMatchObject({
      code: "EMAIL_IN_USE_OTHER_METHOD",
      status: 409,
    });
    expect(prismaMock.authIdentity.create).not.toHaveBeenCalled();
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });

  it("the e-mail comparison ignores case (the lookup is case-insensitive)", async () => {
    prismaMock.user.findFirst.mockResolvedValue(null);
    prismaMock.user.create.mockResolvedValue({ id: "new" });
    await resolveOAuthIdentity("GOOGLE", "g", { name: "N", email: "Vitima@X.com" });
    expect(prismaMock.user.findFirst.mock.calls[0]![0].where.email).toEqual({ equals: "Vitima@X.com", mode: "insensitive" });
  });

  it("a returning social user (identity already linked) still signs in", async () => {
    prismaMock.authIdentity.findUnique.mockResolvedValue({ user: { id: "u1", isAdmin: false } });
    await expect(resolveOAuthIdentity("GOOGLE", "g-1", { name: "X", email: "a@b.com" })).resolves.toMatchObject({ isNew: false });
    expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
  });

  it("a brand new e-mail still creates the account", async () => {
    prismaMock.user.findFirst.mockResolvedValue(null);
    prismaMock.user.create.mockResolvedValue({ id: "new" });
    await expect(resolveOAuthIdentity("DISCORD", "d-1", { name: "N", email: "novo@x.com" })).resolves.toMatchObject({ isNew: true });
  });
});
