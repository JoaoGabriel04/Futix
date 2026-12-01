import { describe, it, expect } from "vitest";
import { base32Decode, base32Encode, generateSecret, otpauthUri, totpAt, verifyTotp } from "./totp.js";

// RFC 6238 appendix B, SHA-1: the shared secret is the ASCII string "12345678901234567890"
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890"));
const stepOf = (unixSeconds: number) => Math.floor(unixSeconds / 30);

describe("base32", () => {
  it("round-trips arbitrary bytes", () => {
    const bytes = Buffer.from([0, 1, 2, 250, 251, 252, 253, 254, 255, 7, 8]);
    expect(base32Decode(base32Encode(bytes)).equals(bytes)).toBe(true);
  });
  it("encodes the RFC secret as the known string", () => {
    expect(RFC_SECRET).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  });
  it("decoding ignores case, spaces and padding (authenticator apps show keys in groups)", () => {
    expect(base32Decode("gezd gnbv gy3t qojq gezd gnbv gy3t qojq==").toString()).toBe("12345678901234567890");
  });
  it("rejects characters outside the alphabet", () => {
    expect(() => base32Decode("GEZD1!")).toThrow();
  });
});

describe("totpAt: official RFC 6238 test vectors (6 digits)", () => {
  it.each([
    [59, "287082"],
    [1111111109, "081804"],
    [1111111111, "050471"],
    [1234567890, "005924"],
    [2000000000, "279037"],
  ])("at unix time %i the code is %s", (t, code) => {
    expect(totpAt(RFC_SECRET, stepOf(t))).toBe(code);
  });
});

describe("verifyTotp", () => {
  const now = 1234567890 * 1000;
  const step = stepOf(1234567890);

  it("accepts the current code and returns its step", () => {
    expect(verifyTotp(RFC_SECRET, "005924", { now })).toBe(step);
  });

  it("tolerates one step of clock drift either way, but not two", () => {
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step - 1), { now })).toBe(step - 1);
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step + 1), { now })).toBe(step + 1);
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step - 2), { now })).toBeNull();
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step + 2), { now })).toBeNull();
  });

  it("a code that was already used (or an older one) is refused: no replay", () => {
    expect(verifyTotp(RFC_SECRET, "005924", { now, lastStep: step })).toBeNull();
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step - 1), { now, lastStep: step })).toBeNull();
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step + 1), { now, lastStep: step })).toBe(step + 1);
  });

  it("refuses malformed input without throwing", () => {
    for (const bad of ["", "12345", "1234567", "abcdef", "00 5924x", " "]) {
      expect(verifyTotp(RFC_SECRET, bad, { now })).toBeNull();
    }
  });

  it("accepts the code typed with a space in the middle, as authenticator apps display it", () => {
    expect(verifyTotp(RFC_SECRET, "005 924", { now })).toBe(step);
  });
});

describe("generateSecret / otpauthUri", () => {
  it("makes a fresh 160-bit secret each time", () => {
    const a = generateSecret();
    const b = generateSecret();
    expect(a).not.toBe(b);
    expect(base32Decode(a)).toHaveLength(20);
  });
  it("builds the URI authenticator apps import", () => {
    const uri = otpauthUri("ABCDEFGH", "admin@futix.com");
    expect(uri).toBe("otpauth://totp/Futix:admin%40futix.com?secret=ABCDEFGH&issuer=Futix&algorithm=SHA1&digits=6&period=30");
  });
});
