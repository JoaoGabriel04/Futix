import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request } from "express";

const envMock = vi.hoisted(() => ({ env: { WEB_PROXY_SECRET: undefined as string | undefined } }));
vi.mock("../env.js", () => envMock);

import { clientIp } from "./clientIp.js";

const req = (headers: Record<string, string>, ip = "1.1.1.1", peer = "9.9.9.9") =>
  ({ headers, ip, socket: { remoteAddress: peer } }) as unknown as Request;

const SECRET = "s".repeat(24);

describe("clientIp", () => {
  beforeEach(() => {
    envMock.env.WEB_PROXY_SECRET = undefined;
  });

  it("without a configured secret (dev) it is Express' req.ip", () => {
    expect(clientIp(req({ "x-client-ip": "5.5.5.5" }))).toBe("1.1.1.1");
  });

  it("with the secret, the web app's x-client-ip is trusted", () => {
    envMock.env.WEB_PROXY_SECRET = SECRET;
    expect(clientIp(req({ "x-web-proxy-secret": SECRET, "x-client-ip": "5.5.5.5" }))).toBe("5.5.5.5");
  });

  it("with the secret configured, a forged x-client-ip WITHOUT the secret is ignored (TCP peer is used)", () => {
    envMock.env.WEB_PROXY_SECRET = SECRET;
    expect(clientIp(req({ "x-client-ip": "5.5.5.5", "x-forwarded-for": "6.6.6.6" }))).toBe("9.9.9.9");
  });

  it("a wrong secret is ignored", () => {
    envMock.env.WEB_PROXY_SECRET = SECRET;
    expect(clientIp(req({ "x-web-proxy-secret": "x".repeat(24), "x-client-ip": "5.5.5.5" }))).toBe("9.9.9.9");
  });

  it("a secret of a different length does not throw (timing-safe compare guard)", () => {
    envMock.env.WEB_PROXY_SECRET = SECRET;
    expect(clientIp(req({ "x-web-proxy-secret": "short", "x-client-ip": "5.5.5.5" }))).toBe("9.9.9.9");
  });

  it("rejects an absurdly long client address", () => {
    envMock.env.WEB_PROXY_SECRET = SECRET;
    expect(clientIp(req({ "x-web-proxy-secret": SECRET, "x-client-ip": "a".repeat(200) }))).toBe("9.9.9.9");
  });
});
