import { describe, it, expect, vi, beforeEach } from "vitest";
import bcrypt from "bcryptjs";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: { user: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() } },
}));
vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));

import { createAdminAccount } from "./createAdmin.js";

const GOOD = { email: "Master@Futix.com", password: "uma-senha-bem-longa-1" };

beforeEach(() => {
  vi.resetAllMocks();
  prismaMock.user.findFirst.mockResolvedValue(null);
  prismaMock.user.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "adm", ...data }));
});

describe("createAdminAccount", () => {
  it("creates the single admin with a bcrypt hash (never the plain password) and a normalised e-mail", async () => {
    const r = await createAdminAccount(GOOD);
    expect(r).toEqual({ id: "adm", created: true });
    const data = prismaMock.user.create.mock.calls[0]![0].data;
    expect(data).toMatchObject({ email: "master@futix.com", isAdmin: true });
    expect(data.passwordHash).not.toContain(GOOD.password);
    expect(await bcrypt.compare(GOOD.password, data.passwordHash)).toBe(true);
  });

  it("refuses a short password and an invalid e-mail", async () => {
    await expect(createAdminAccount({ ...GOOD, password: "curta" })).rejects.toThrow(/pelo menos 12/);
    await expect(createAdminAccount({ ...GOOD, email: "sem-arroba" })).rejects.toThrow(/e-mail/i);
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });

  it("refuses to create a second admin (only one exists)", async () => {
    prismaMock.user.findFirst.mockResolvedValueOnce({ id: "other", email: "outro@futix.com", isAdmin: true });
    await expect(createAdminAccount(GOOD)).rejects.toThrow(/já existe um administrador/i);
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });

  it("running again for the same admin e-mail resets its password instead of failing", async () => {
    prismaMock.user.findFirst.mockResolvedValueOnce({ id: "adm", email: "master@futix.com", isAdmin: true });
    const r = await createAdminAccount(GOOD);
    expect(r).toEqual({ id: "adm", created: false });
    expect(prismaMock.user.update.mock.calls[0]![0].data).toMatchObject({ sessionVersion: { increment: 1 } });
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });

  it("refuses an e-mail that already belongs to a normal player (never promotes an existing account)", async () => {
    prismaMock.user.findFirst
      .mockResolvedValueOnce(null) // no admin yet
      .mockResolvedValueOnce({ id: "p1", email: "master@futix.com", isAdmin: false });
    await expect(createAdminAccount(GOOD)).rejects.toThrow(/já pertence a uma conta comum/i);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });
});
