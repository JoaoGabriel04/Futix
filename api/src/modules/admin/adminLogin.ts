import type { User } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { loginWithEmail } from "../auth/auth.service.js";
import { assertAdminNotLocked, recordAdminLoginFailure, recordAdminLoginSuccess, requireAdminSecondFactor } from "./adminSecurity.js";

/**
 * E-mail + password login with the extra rules of the administrator account: a lockout after repeated
 * failures and the two-factor code. Ordinary players take exactly the same path as before (nothing here
 * is counted against them: a lockout on normal accounts would let anyone lock anybody out).
 */
export async function loginWithSecondFactor(
  email: string,
  password: string,
  totp: string | undefined,
): Promise<Omit<User, "passwordHash">> {
  const admin = await prisma.user.findFirst({
    where: { email: { equals: email.trim(), mode: "insensitive" }, isAdmin: true },
    select: { id: true },
  });

  // Before the password: a locked account is not tried at all, so the lock cannot be used to test passwords
  if (admin) await assertAdminNotLocked(admin.id);

  let user: Omit<User, "passwordHash">;
  try {
    user = await loginWithEmail(email, password);
  } catch (err) {
    if (admin && (err as { code?: string }).code === "INVALID_CREDENTIALS") await recordAdminLoginFailure(admin.id);
    throw err;
  }

  if (user.isAdmin) {
    await requireAdminSecondFactor(user.id, totp);
    await recordAdminLoginSuccess(user.id);
  }
  return user;
}
