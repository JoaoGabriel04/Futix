import { describe, it, expect, vi } from "vitest";
import type { Request, Response } from "express";

const envMock = vi.hoisted(() => ({
  env: { WEB_URL: "https://futix.example", NODE_ENV: "production", WEB_EXTRA_ORIGINS: undefined as string | undefined },
}));
vi.mock("../env.js", () => envMock);

import { rejectForeignOrigin } from "./sameOrigin.js";

function run(method: string, headers: Record<string, string> = {}) {
  const next = vi.fn();
  rejectForeignOrigin({ method, headers } as unknown as Request, {} as Response, next);
  return next.mock.calls[0]![0] as (Error & { status: number; code: string }) | undefined;
}

describe("rejectForeignOrigin (global CSRF guard)", () => {
  it.each(["POST", "PUT", "PATCH", "DELETE"])("%s from another site is refused (403 FORBIDDEN_ORIGIN)", (method) => {
    const err = run(method, { origin: "https://evil.example" });
    expect(err).toMatchObject({ status: 403, code: "FORBIDDEN_ORIGIN" });
  });

  it("an opaque 'null' origin (sandboxed iframe, file://) is refused too", () => {
    expect(run("POST", { origin: "null" })).toMatchObject({ status: 403 });
  });

  it("a lookalike origin is refused (exact match only)", () => {
    expect(run("POST", { origin: "https://futix.example.evil.com" })).toMatchObject({ status: 403 });
    expect(run("POST", { origin: "http://futix.example" })).toMatchObject({ status: 403 });
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"])("%s from our own web app passes", (method) => {
    expect(run(method, { origin: "https://futix.example" })).toBeUndefined();
  });

  it("a request without Origin (server-to-server, scripts) passes: no cross-site browser can send it", () => {
    expect(run("POST")).toBeUndefined();
    expect(run("DELETE")).toBeUndefined();
  });

  it.each(["GET", "HEAD", "OPTIONS"])("safe method %s is never blocked, whatever the origin", (method) => {
    expect(run(method, { origin: "https://evil.example" })).toBeUndefined();
  });
});

describe("origin matching is tolerant of formatting (a mismatch would block every POST in production)", () => {
  it("a trailing slash or different case in WEB_URL / the Origin header does not matter", () => {
    envMock.env.WEB_URL = "https://Futix.example/";
    expect(run("POST", { origin: "https://futix.example" })).toBeUndefined();
    expect(run("POST", { origin: "HTTPS://FUTIX.EXAMPLE/" })).toBeUndefined();
    envMock.env.WEB_URL = "https://futix.example";
  });

  it("WEB_EXTRA_ORIGINS lets a second domain (custom domain next to *.vercel.app) through", () => {
    envMock.env.WEB_EXTRA_ORIGINS = " https://futix.app , https://futix-preview.vercel.app/ ";
    expect(run("POST", { origin: "https://futix.app" })).toBeUndefined();
    expect(run("DELETE", { origin: "https://futix-preview.vercel.app" })).toBeUndefined();
    expect(run("POST", { origin: "https://evil.example" })).toMatchObject({ status: 403 });
    envMock.env.WEB_EXTRA_ORIGINS = undefined;
  });

  it("an empty WEB_EXTRA_ORIGINS does not accidentally allow an empty/odd origin", () => {
    envMock.env.WEB_EXTRA_ORIGINS = ",,";
    expect(run("POST", { origin: "" })).toMatchObject({ status: 403 });
    envMock.env.WEB_EXTRA_ORIGINS = undefined;
  });
});
