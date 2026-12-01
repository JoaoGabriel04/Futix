"use client";

import { useState } from "react";
import { toast } from "sonner";
import { ShieldCheck } from "lucide-react";
import { Button } from "../ui/Button";
import { apiFetch } from "../../lib/api";

/**
 * Two-factor authentication is mandatory for the administrator: until it is on, this is the only thing
 * the panel shows. The key is typed (or the link opened) in an authenticator app, then confirmed with a code.
 */
export function TwoFactorSetup() {
  const [setup, setSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  async function start() {
    setBusy(true);
    try {
      setSetup(await apiFetch<{ secret: string; otpauthUri: string }>("/admin/2fa/setup", { method: "POST" }));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    setBusy(true);
    try {
      await apiFetch("/admin/2fa/enable", { method: "POST", body: JSON.stringify({ code }) });
      // Every session was ended on purpose (one opened before 2FA must not survive): sign in again, now with the code
      await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
      toast.success("Verificação em duas etapas ativada. Entre de novo, agora com o código.", { duration: 8000 });
      window.location.href = "/entrar";
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const grouped = setup?.secret.match(/.{1,4}/g)?.join(" ") ?? "";

  return (
    <div className="flex min-h-dvh items-center justify-center bg-bg-app p-[var(--space-xl)]">
      <div className="flex w-[520px] max-w-full flex-col gap-[var(--space-lg)] rounded-[var(--radius-lg)] border border-border-default bg-bg-surface p-[var(--space-2xl)]">
        <div className="flex items-center gap-[var(--space-md)]">
          <ShieldCheck size={28} className="text-accent-default" aria-hidden />
          <h1 className="text-heading-h2 text-text-primary">Ative a verificação em duas etapas</h1>
        </div>
        <p className="text-body-regular text-text-secondary">
          Para usar o painel do administrador é obrigatório proteger a conta com um aplicativo autenticador (Google Authenticator, Authy, 1Password ou parecido). Sem isso, nada do painel é liberado.
        </p>

        {!setup ? (
          <Button variant="Primary" size="Large" onClick={() => void start()} disabled={busy}>
            {busy ? "Gerando..." : "Gerar chave"}
          </Button>
        ) : (
          <>
            <ol className="flex list-decimal flex-col gap-[var(--space-md)] pl-[var(--space-xl)] text-body-regular text-text-secondary">
              <li>No aplicativo, adicione uma conta e escolha digitar a chave manualmente.</li>
              <li>
                Chave (guarde num lugar seguro, ela não será mostrada de novo):
                <code className="mt-[var(--space-xs)] block select-all rounded-md bg-bg-raised px-[var(--space-md)] py-[var(--space-sm)] text-body-strong tracking-wider text-text-primary">{grouped}</code>
              </li>
              <li>
                Ou abra este link no celular que tem o aplicativo:{" "}
                <a href={setup.otpauthUri} className="text-accent-default underline">adicionar ao autenticador</a>
              </li>
              <li>Digite aqui o código de 6 dígitos que o aplicativo mostrar:</li>
            </ol>
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={7}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="000000"
              aria-label="Código de 6 dígitos"
              className="h-[52px] w-full rounded-md border border-border-default bg-bg-app px-[var(--space-lg)] text-center text-heading-h2 tracking-[0.3em] text-text-primary outline-none focus:border-accent-default"
            />
            <Button variant="Primary" size="Large" onClick={() => void confirm()} disabled={busy || code.replace(/\s/g, "").length !== 6}>
              {busy ? "Confirmando..." : "Confirmar e ativar"}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
