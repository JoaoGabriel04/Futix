import { describe, it, expect, vi } from "vitest";

vi.mock("../env.js", () => ({ env: { JWT_SECRET: "test-secret-key-that-is-long-enough-for-validation" } }));

import { decryptSecret, encryptSecret } from "./secretBox.js";

describe("secretBox (AES-256-GCM)", () => {
  it("round-trips a secret", () => {
    expect(decryptSecret(encryptSecret("GEZDGNBVGY3TQOJQ"))).toBe("GEZDGNBVGY3TQOJQ");
  });

  it("never stores the plain value and produces a different ciphertext each time", () => {
    const a = encryptSecret("GEZDGNBVGY3TQOJQ");
    const b = encryptSecret("GEZDGNBVGY3TQOJQ");
    expect(a).not.toContain("GEZDGNBVGY3TQOJQ");
    expect(a).not.toBe(b);
  });

  it("a tampered ciphertext is refused (authenticated encryption)", () => {
    const parts = encryptSecret("GEZDGNBVGY3TQOJQ").split(":");
    const ct = Buffer.from(parts[3]!, "base64");
    ct[0] = ct[0]! ^ 1;
    parts[3] = ct.toString("base64");
    expect(() => decryptSecret(parts.join(":"))).toThrow();
  });

  it("garbage input is refused", () => {
    expect(() => decryptSecret("not-a-secret")).toThrow();
  });
});
