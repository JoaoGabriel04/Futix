import { describe, it, expect } from "vitest";
import jwt from "jsonwebtoken";

// env.ts validates process.env at import time
process.env["DATABASE_URL"] ??= "postgresql://u:p@localhost:5432/t";
process.env["JWT_SECRET"] ??= "x".repeat(40);
process.env["WEB_URL"] ??= "http://localhost:3000";
process.env["API_URL"] ??= "http://localhost:4000";

const { signAccess, signRefresh, signSocketToken, signLink, verifyToken } = await import("./jwt.js");
const { env } = await import("../env.js");

describe("token types", () => {
  it("an access token verifies as access and carries the session version", () => {
    expect(verifyToken(signAccess("u1", 3), "access")).toEqual({ userId: "u1", sessionVersion: 3 });
  });

  it("a refresh token verifies as refresh and carries the session version", () => {
    expect(verifyToken(signRefresh("u1", 4), "refresh")).toEqual({ userId: "u1", sessionVersion: 4 });
  });

  it("a refresh token is NOT accepted as an access token (it would skip the sessionVersion check)", () => {
    expect(() => verifyToken(signRefresh("u1", 0))).toThrowError("Token inválido.");
    expect(() => verifyToken(signRefresh("u1", 0), "access")).toThrowError("Token inválido.");
  });

  it("an access token is NOT accepted where a refresh token is required", () => {
    expect(() => verifyToken(signAccess("u1", 0), "refresh")).toThrowError("Token inválido.");
  });

  it("the 30 s socket token (handed to browser JS) is NOT accepted as an access or refresh token", () => {
    const socket = signSocketToken("u1");
    expect(() => verifyToken(socket)).toThrowError("Token inválido.");
    expect(() => verifyToken(socket, "refresh")).toThrowError("Token inválido.");
  });

  it("the OAuth link token is NOT accepted as a session token", () => {
    expect(() => verifyToken(signLink("u1", false))).toThrowError("Token inválido.");
  });

  it("tokens without a type (issued before this fix) are rejected", () => {
    const legacy = jwt.sign({ userId: "u1", sessionVersion: 0 }, env.JWT_SECRET, { expiresIn: "5m" });
    expect(() => verifyToken(legacy)).toThrowError("Token inválido.");
  });
});
