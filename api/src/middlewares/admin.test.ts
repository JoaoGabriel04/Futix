import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response } from "express";

const envMock = vi.hoisted(() => ({ env: { ADMIN_USER_IDS: undefined as string | undefined } }));
vi.mock("../env.js", () => envMock);

import { isAdminUser, requireAdmin } from "./admin.js";

function run(userId: string | undefined, method = "GET", path = "/admin/communities") {
  const next = vi.fn();
  const res = {} as Response;
  requireAdmin({ userId, method, path } as unknown as Request, res, next);
  return next.mock.calls[0]![0] as (Error & { status: number; code: string }) | undefined;
}

beforeEach(() => {
  envMock.env.ADMIN_USER_IDS = "adm1, adm2 ,";
});

describe("requireAdmin", () => {
  it("lets a listed admin through (spaces and trailing commas in the list are tolerated)", () => {
    expect(run("adm1")).toBeUndefined();
    expect(run("adm2")).toBeUndefined();
  });

  it("answers a non-admin with 404 NOT_FOUND, like an unknown route (does not reveal the area exists)", () => {
    const err = run("someone", "POST", "/admin/communities/x/verify");
    expect(err).toMatchObject({ status: 404, code: "NOT_FOUND" });
    expect(err!.message).toContain("POST /admin/communities/x/verify");
  });

  it("nobody is admin when the variable is unset or empty", () => {
    envMock.env.ADMIN_USER_IDS = undefined;
    expect(run("adm1")).toMatchObject({ status: 404 });
    envMock.env.ADMIN_USER_IDS = "  ";
    expect(run("adm1")).toMatchObject({ status: 404 });
  });

  it("an empty or missing userId is never an admin, even with an empty entry in the list", () => {
    envMock.env.ADMIN_USER_IDS = ",,";
    expect(run("")).toMatchObject({ status: 404 });
    expect(run(undefined)).toMatchObject({ status: 404 });
    expect(isAdminUser("")).toBe(false);
  });
});
