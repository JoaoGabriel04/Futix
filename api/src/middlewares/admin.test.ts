import { describe, it, expect, vi } from "vitest";
import type { Request, Response } from "express";
import { blockAdminAccount, isDesktopClient, requireAdmin, requireDesktop } from "./admin.js";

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

const DESKTOP_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36";
const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1";
const ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126 Mobile Safari/537.36";
const IPAD_UA = "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";

describe("isDesktopClient (a soft barrier: the device type cannot be proven, only inferred)", () => {
  it("accepts a desktop browser", () => {
    expect(isDesktopClient({ "x-client-user-agent": DESKTOP_UA })).toBe(true);
    expect(isDesktopClient({ "user-agent": DESKTOP_UA })).toBe(true);
  });

  it("refuses phones and tablets by user agent", () => {
    for (const ua of [IPHONE_UA, ANDROID_UA, IPAD_UA]) {
      expect(isDesktopClient({ "x-client-user-agent": ua })).toBe(false);
    }
  });

  it("refuses when the browser says it is mobile (client hint), even with a desktop-looking agent", () => {
    expect(isDesktopClient({ "x-client-user-agent": DESKTOP_UA, "x-client-mobile": "?1" })).toBe(false);
  });

  it("prefers the agent forwarded by the web app over the server-to-server one", () => {
    expect(isDesktopClient({ "x-client-user-agent": IPHONE_UA, "user-agent": "node" })).toBe(false);
    expect(isDesktopClient({ "x-client-user-agent": DESKTOP_UA, "user-agent": "node" })).toBe(true);
  });

  it("a missing agent is not treated as desktop", () => {
    expect(isDesktopClient({})).toBe(false);
  });
});

describe("requireDesktop", () => {
  const go = (headers: Record<string, string>) => {
    const next = vi.fn();
    requireDesktop({ headers } as unknown as Request, {} as Response, next);
    return next.mock.calls[0]![0] as (Error & { status: number; code: string }) | undefined;
  };
  it("lets a desktop through and answers 403 DESKTOP_ONLY to a phone", () => {
    expect(go({ "x-client-user-agent": DESKTOP_UA })).toBeUndefined();
    expect(go({ "x-client-user-agent": IPHONE_UA })).toMatchObject({ status: 403, code: "DESKTOP_ONLY" });
  });
});
