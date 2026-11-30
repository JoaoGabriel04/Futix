import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock, createMock } = vi.hoisted(() => ({
  prismaMock: { user: { findFirst: vi.fn() } },
  createMock: vi.fn(),
}));
vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("./createAdmin.js", () => ({ createAdminAccount: createMock }));

import { ensureAdminAccount } from "./ensureAdmin.js";

const log = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() });
const CREDS = { email: "master@futix.com", password: "uma-senha-bem-longa-1" };

beforeEach(() => vi.resetAllMocks());

describe("ensureAdminAccount (runs at startup)", () => {
  it("an admin already exists: passes on without touching anything, even if credentials are set (never resets a password at boot)", async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: "adm" });
    const l = log();
    await expect(ensureAdminAccount(CREDS, l)).resolves.toBe("exists");
    expect(createMock).not.toHaveBeenCalled();
  });

  it("no admin and credentials configured: creates it", async () => {
    prismaMock.user.findFirst.mockResolvedValue(null);
    createMock.mockResolvedValue({ id: "adm", created: true });
    const l = log();
    await expect(ensureAdminAccount(CREDS, l)).resolves.toBe("created");
    expect(createMock).toHaveBeenCalledWith(CREDS);
    expect(l.info).toHaveBeenCalled();
  });

  it("no admin and no credentials: logs an error naming the variables and does not crash the server", async () => {
    prismaMock.user.findFirst.mockResolvedValue(null);
    const l = log();
    await expect(ensureAdminAccount({}, l)).resolves.toBe("missing-credentials");
    expect(createMock).not.toHaveBeenCalled();
    expect(l.error.mock.calls[0]!.join(" ")).toMatch(/ADMIN_EMAIL/);
    expect(l.error.mock.calls[0]!.join(" ")).toMatch(/ADMIN_PASSWORD/);
  });

  it("only one of the two variables set counts as missing", async () => {
    prismaMock.user.findFirst.mockResolvedValue(null);
    await expect(ensureAdminAccount({ email: "a@b.com" }, log())).resolves.toBe("missing-credentials");
    await expect(ensureAdminAccount({ password: "x".repeat(20) }, log())).resolves.toBe("missing-credentials");
  });

  it("invalid credentials (e.g. a short password): logs the reason, never the password, and does not throw", async () => {
    prismaMock.user.findFirst.mockResolvedValue(null);
    createMock.mockRejectedValue(new Error("A senha precisa ter pelo menos 12 caracteres."));
    const l = log();
    await expect(ensureAdminAccount(CREDS, l)).resolves.toBe("failed");
    const logged = JSON.stringify([l.error.mock.calls, l.warn.mock.calls, l.info.mock.calls]);
    expect(logged).toContain("pelo menos 12");
    expect(logged).not.toContain(CREDS.password);
  });

  it("two instances starting together: the loser of the single-admin index counts as 'exists'", async () => {
    prismaMock.user.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "adm" });
    createMock.mockRejectedValue(Object.assign(new Error("unique"), { code: "P2002" }));
    await expect(ensureAdminAccount(CREDS, log())).resolves.toBe("exists");
  });

  it("a database failure while checking does not crash the boot either", async () => {
    prismaMock.user.findFirst.mockRejectedValue(new Error("db down"));
    await expect(ensureAdminAccount(CREDS, log())).resolves.toBe("failed");
  });
});
