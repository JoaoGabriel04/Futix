import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response } from "express";

process.env["DATABASE_URL"] ??= "postgresql://u:p@localhost:5432/t";
process.env["JWT_SECRET"] ??= "x".repeat(40);
process.env["WEB_URL"] ??= "http://localhost:3000";
process.env["API_URL"] ??= "http://localhost:4000";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: { user: { update: vi.fn() } },
}));
vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));

const { handleLogout } = await import("./auth.controller.js");
const { signAccess, signRefresh, signSocketToken } = await import("../../lib/jwt.js");

function run(cookies: Record<string, string>) {
  const end = vi.fn();
  const status = vi.fn().mockReturnValue({ end });
  const req = { cookies } as unknown as Request;
  const res = { status } as unknown as Response;
  return handleLogout(req, res).then(() => ({ status, end }));
}

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.user.update.mockResolvedValue({});
});

describe("handleLogout — server-side revocation", () => {
  it("bumps the user's sessionVersion (kills every access/refresh token issued before)", async () => {
    const { status } = await run({ access_token: signAccess("u1", 4) });

    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { sessionVersion: { increment: 1 } },
    });
    expect(status).toHaveBeenCalledWith(204);
  });

  it("works with only the refresh token (the access token already expired)", async () => {
    await run({ refresh_token: signRefresh("u2", 0) });
    expect(prismaMock.user.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "u2" } }));
  });

  it("with no cookies there is nothing to revoke, and it still succeeds", async () => {
    const { status } = await run({});
    expect(prismaMock.user.update).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(204);
  });

  it("a forged/expired token revokes nothing (cannot be used to log somebody else out)", async () => {
    const { status } = await run({ access_token: "garbage", refresh_token: "garbage" });
    expect(prismaMock.user.update).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(204);
  });

  it("a socket token is not a session: it cannot trigger a logout", async () => {
    await run({ access_token: signSocketToken("u3") });
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it("a user that no longer exists is not an error", async () => {
    prismaMock.user.update.mockRejectedValue(new Error("P2025"));
    const { status } = await run({ access_token: signAccess("ghost", 0) });
    expect(status).toHaveBeenCalledWith(204);
  });
});
