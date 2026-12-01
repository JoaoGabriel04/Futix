import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response } from "express";

const { stateMock } = vi.hoisted(() => ({ stateMock: vi.fn() }));
vi.mock("../modules/admin/adminSecurity.js", () => ({ getTwoFactorState: stateMock }));

import { requireAdminTwoFactor } from "./adminTwoFactor.js";

async function run() {
  const next = vi.fn();
  await requireAdminTwoFactor({ userId: "adm" } as unknown as Request, {} as Response, next);
  return next.mock.calls[0]![0] as (Error & { status: number; code: string }) | undefined;
}

beforeEach(() => vi.resetAllMocks());

describe("requireAdminTwoFactor", () => {
  it("lets the admin through once 2FA is on", async () => {
    stateMock.mockResolvedValue(true);
    expect(await run()).toBeUndefined();
  });

  it("without 2FA the whole panel API answers 403 TWO_FACTOR_REQUIRED (enrolment is mandatory)", async () => {
    stateMock.mockResolvedValue(false);
    expect(await run()).toMatchObject({ status: 403, code: "TWO_FACTOR_REQUIRED" });
  });

  it("a failure reading the state fails closed (error, not access)", async () => {
    stateMock.mockRejectedValue(new Error("db down"));
    const err = await run();
    expect(err).toBeInstanceOf(Error);
    expect(err!.message).toBe("db down");
  });
});
