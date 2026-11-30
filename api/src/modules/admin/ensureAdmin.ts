import { prisma } from "../../lib/prisma.js";
import { createAdminAccount } from "./createAdmin.js";

type Log = { info: (...a: unknown[]) => void; warn: (...a: unknown[]) => void; error: (...a: unknown[]) => void };

export type EnsureAdminResult = "exists" | "created" | "missing-credentials" | "failed";

/**
 * Startup check: the Futix administrator must exist. If there is one, pass on (it never touches an
 * existing account, so a password is never reset by a restart). If not, create it from ADMIN_EMAIL and
 * ADMIN_PASSWORD. It never throws: a problem is logged loudly and the API still boots, because taking
 * the whole service down over the admin account would hurt every player.
 */
export async function ensureAdminAccount(
  credentials: { email?: string | undefined; password?: string | undefined },
  log: Log,
): Promise<EnsureAdminResult> {
  try {
    if (await prisma.user.findFirst({ where: { isAdmin: true }, select: { id: true } })) {
      log.info("Administrador verificado: já existe.");
      return "exists";
    }

    const { email, password } = credentials;
    if (!email || !password) {
      log.error(
        "Nenhum administrador existe e ADMIN_EMAIL/ADMIN_PASSWORD não estão definidos: o painel do admin está inacessível. Defina as duas variáveis e reinicie.",
      );
      return "missing-credentials";
    }

    try {
      await createAdminAccount({ email, password });
      log.info("Conta de administrador criada na inicialização.");
      return "created";
    } catch (err) {
      // Another instance created it a moment ago (the database allows a single admin)
      if (typeof err === "object" && err !== null && (err as { code?: string }).code === "P2002") {
        if (await prisma.user.findFirst({ where: { isAdmin: true }, select: { id: true } })) return "exists";
      }
      // The message never contains the password (createAdminAccount only reports the rule that failed)
      log.error(`Não foi possível criar o administrador: ${err instanceof Error ? err.message : "erro desconhecido"}`);
      return "failed";
    }
  } catch (err) {
    log.error(`Não foi possível verificar o administrador: ${err instanceof Error ? err.message : "erro desconhecido"}`);
    return "failed";
  }
}
