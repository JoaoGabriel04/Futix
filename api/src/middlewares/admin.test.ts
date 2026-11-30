import { describe, it, expect, vi } from "vitest";
import type { Request, Response } from "express";
import { blockAdminAccount, requireAdmin } from "./admin.js";

function run(mw: typeof requireAdmin, req: Partial<Request> & { isAdmin?: boolean }) {
  const next = vi.fn();
  mw({ method: "GET", path: "/admin/communities", ...req } as unknown as Request, {} as Response, next);
  return next.mock.calls[0]![0] as (Error & { status: number; code: string }) | undefined;
}

describe("requireAdmin", () => {
  it("lets the admin account through", () => {
    expect(run(requireAdmin, { isAdmin: true })).toBeUndefined();
  });

  it("answers anyone else with 404 NOT_FOUND, like an unknown route (the area is not even confirmed to exist)", () => {
    const err = run(requireAdmin, { isAdmin: false, method: "POST", path: "/admin/communities/x/verify" });
    expect(err).toMatchObject({ status: 404, code: "NOT_FOUND" });
    expect(err!.message).toContain("POST /admin/communities/x/verify");
  });

  it("a request that never got the flag (not authenticated by requireAuth) is not admin", () => {
    expect(run(requireAdmin, {})).toMatchObject({ status: 404 });
  });
});

describe("blockAdminAccount", () => {
  it("refuses the admin account on routes meant for players (403)", () => {
    expect(run(blockAdminAccount, { isAdmin: true })).toMatchObject({ status: 403, code: "ADMIN_ACCOUNT_RESTRICTED" });
  });

  it("lets everybody else through", () => {
    expect(run(blockAdminAccount, { isAdmin: false })).toBeUndefined();
    expect(run(blockAdminAccount, {})).toBeUndefined();
  });
});
