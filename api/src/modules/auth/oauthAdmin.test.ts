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
