// Recovery: turns the administrator's two-factor authentication OFF and forgets its key (and clears any
// login lockout). The admin then signs in with the password and is made to enrol again.
// Use it when the authenticator device is lost. It needs database access, which is the point.
//
//   pnpm --filter api admin:2fa-reset
import { prisma } from "../src/lib/prisma.js";
import { resetTotp } from "../src/modules/admin/adminSecurity.js";

try {
  const admin = await prisma.user.findFirst({ where: { isAdmin: true }, select: { id: true, email: true } });
  if (!admin) {
    console.error("Não existe administrador.");
    process.exitCode = 1;
  } else {
    await resetTotp(admin.id);
    console.log(`Verificação em duas etapas redefinida para ${admin.email ?? admin.id}. No próximo login será preciso ativar de novo.`);
  }
} catch (e) {
  console.error(`Não foi possível: ${(e as Error).message}`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
