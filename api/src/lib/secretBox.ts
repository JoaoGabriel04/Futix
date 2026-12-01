import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { env } from "../env.js";

// Encrypts small secrets (the admin's 2FA key) before they reach the database, so a leaked backup or a
// read-only SQL injection does not hand over a working second factor. The key is derived from JWT_SECRET,
// which already lives only in the host environment. (Rotating JWT_SECRET makes stored keys unreadable:
// the admin then resets 2FA with the admin:2fa-reset script and enrols again.)

const key = () => createHash("sha256").update(`futix-secret-box:${env.JWT_SECRET}`).digest();

/** Format: v1:<iv>:<tag>:<ciphertext>, each base64. */
export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), ct.toString("base64")].join(":");
}

export function decryptSecret(boxed: string): string {
  const [version, iv, tag, ct] = boxed.split(":");
  if (version !== "v1" || !iv || !tag || !ct) throw new Error("Segredo em formato inválido.");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64")), decipher.final()]).toString("utf8");
}
