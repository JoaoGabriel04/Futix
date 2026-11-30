// Creates (or resets the password of) the single Futix administrator account.
//
//   ADMIN_EMAIL=... ADMIN_PASSWORD=... pnpm --filter api admin:create
//
// The credentials come from the environment at run time and are never stored in the repository.
// Run it against the database you want (locally with api/.env, or in production with that DATABASE_URL).
import { createAdminAccount } from "../src/modules/admin/createAdmin.js";
import { prisma } from "../src/lib/prisma.js";

const email = process.env["ADMIN_EMAIL"] ?? "";
const password = process.env["ADMIN_PASSWORD"] ?? "";

try {
  const r = await createAdminAccount({ email, password });
  console.log(r.created ? `Admin criado (id ${r.id}).` : `Senha do admin redefinida (id ${r.id}); sessões anteriores foram encerradas.`);
} catch (e) {
  console.error(`Não foi possível: ${(e as Error).message}`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
