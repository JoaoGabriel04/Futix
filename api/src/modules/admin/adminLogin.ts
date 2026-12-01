import type { User } from "@prisma/client";
import { loginWithEmail } from "../auth/auth.service.js";
import { recordAdminLoginSuccess, requireAdminSecondFactor } from "./adminSecurity.js";

/**
 * E-mail + password login with the extra rule of the administrator account: the two-factor code.
 * Nothing about the admin is looked up or revealed BEFORE the password is right, so a wrong password
 * gets the same generic answer whoever the e-mail belongs to. Ordinary players take exactly the same
 * path as before.
 */
export async function loginWithSecondFactor(
  email: string,
  password: string,
  totp: string | undefined,
): Promise<Omit<User, "passwordHash">> {
  const user = await loginWithEmail(email, password);

  if (user.isAdmin) {
    await requireAdminSecondFactor(user.id, totp);
    await recordAdminLoginSuccess(user.id);
  }
  return user;
}
