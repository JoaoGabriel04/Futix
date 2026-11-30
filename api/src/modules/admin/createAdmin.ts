import bcrypt from "bcryptjs";
import { prisma } from "../../lib/prisma.js";

const MIN_PASSWORD = 12;

/**
 * Creates THE Futix administrator account (there is only one: the database enforces it). This is the
 * only way an admin comes to exist: no route, screen or sign-up can create or promote one. It never
 * promotes an existing player account. Running it again for the same e-mail resets the password and
 * signs the admin out of every session.
 */
export async function createAdminAccount(input: { email: string; password: string }): Promise<{ id: string; created: boolean }> {
  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Informe um e-mail válido.");
  if (input.password.length < MIN_PASSWORD) throw new Error(`A senha precisa ter pelo menos ${MIN_PASSWORD} caracteres.`);

  const existingAdmin = await prisma.user.findFirst({ where: { isAdmin: true } });
  if (existingAdmin && existingAdmin.email?.toLowerCase() !== email) {
    throw new Error("Já existe um administrador. O Futix tem uma única conta de admin.");
  }

  const passwordHash = await bcrypt.hash(input.password, 12);

  if (existingAdmin) {
    await prisma.user.update({
      where: { id: existingAdmin.id },
      data: { passwordHash, sessionVersion: { increment: 1 } },
    });
    return { id: existingAdmin.id, created: false };
  }

  const sameEmail = await prisma.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } } });
  if (sameEmail) throw new Error("Este e-mail já pertence a uma conta comum. Use outro e-mail para o admin.");

  const created = await prisma.user.create({
    data: { name: "Administrador Futix", email, passwordHash, isAdmin: true },
  });
  return { id: created.id, created: true };
}
