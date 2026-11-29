# Plano de Correção — Auth Loop e Cross-Domain

Data: 2026-10-26
Status: aguardando Gate 2.

---

## Estado atual

O loop principal de 401 **já está corrigido** pelo commit `049b235` (proxy catch-all no Next.js).
Este plano trata das lacunas remanescentes identificadas na auditoria.

---

## Item A — Estancar o loop residual

**Prioridade: alta. Risco: baixo.**

### A1 — SWR: não retentar em 401 e 403

**Arquivo:** `web/components/Providers.tsx`

**Trecho atual (linha 9):**
```tsx
<SWRConfig
  value={{
    revalidateOnFocus: false,
    keepPreviousData: true,
    dedupingInterval: 5000,
  }}
>
```

**Trecho proposto:**
```tsx
<SWRConfig
  value={{
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    keepPreviousData: true,
    dedupingInterval: 5000,
    onErrorRetry(error, _key, _config, revalidate, { retryCount }) {
      const status = (error as { status?: number }).status;
      if (status === 401 || status === 403) return;
      if (retryCount >= 3) return;
      setTimeout(() => revalidate({ retryCount }), Math.min(1000 * 2 ** retryCount, 30_000));
    },
  }}
>
```

**Motivo:** SWR padrão retenta indefinidamente com backoff exponencial. Um 401 persistente deve parar imediatamente — o redirect para `/entrar` é responsabilidade do `apiFetch`, não do SWR. `revalidateOnReconnect: false` evita avalanche de revalidações ao reconectar.

**Risco:** Baixo. Só afeta comportamento em erro. Nenhuma feature de negócio depende do retry padrão.

**Como reverter:** Remover o `onErrorRetry` e restaurar o objeto original.

---

### A2 — apiFetch: shared refresh promise

**Arquivo:** `web/lib/api.ts`

**Problema:** Múltiplos hooks montando ao mesmo tempo (ex.: `useMe` + `useRooms`) recebem 401 e cada um dispara seu próprio `POST /api/auth/refresh`. Com refresh token rotation, o segundo pode falhar porque o primeiro já rotacionou o token.

**Trecho atual (linha 34):**
```ts
if (res.status === 401 && path !== "/auth/refresh") {
  const refreshRes = await fetch(`/api/auth/refresh`, {
    method: "POST",
  });
  if (refreshRes.ok) {
    return apiFetch<T>(path, init);
  }
  if (typeof window !== "undefined") {
    window.location.href = "/entrar";
  }
  throw new Error("Sessão expirada. Faça login novamente.");
}
```

**Trecho proposto:**
```ts
// Shared promise para que múltiplos 401 simultâneos façam apenas um refresh.
let refreshPromise: Promise<boolean> | null = null;

function doRefresh(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = fetch("/api/auth/refresh", { method: "POST" })
      .then((r) => r.ok)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

// ...dentro de apiFetch, no lugar do bloco atual:
if (res.status === 401) {
  const refreshed = await doRefresh();
  if (refreshed) {
    return apiFetch<T>(path, init);
  }
  if (typeof window !== "undefined") {
    window.location.href = "/entrar";
  }
  throw new Error("Sessão expirada. Faça login novamente.");
}
```

**Nota:** O guard `path !== "/auth/refresh"` foi removido porque `apiFetch` nunca é chamado com `/auth/refresh` — a chamada de refresh vai direto para `fetch("/api/auth/refresh")`. Se futuramente alguém chamar `apiFetch("/auth/refresh")`, vai cair no proxy (`/api/proxy/auth/refresh`) que não existe na API — o que é correto.

**Motivo:** Evita N refreshes paralelos quando N hooks recebem 401 ao mesmo tempo.

**Risco:** Baixo. O comportamento visível ao usuário é idêntico. O único risco seria uma condição de corrida se o primeiro refresh falhar e o segundo tiver uma chave diferente — improvável e tratado pelo `refreshPromise = null` no `finally`.

**Como reverter:** Remover `doRefresh` e restaurar o bloco original.

---

### A3 — Chaves SWR condicionais (opcional — discutir)

**Arquivos:** `web/hooks/useMe.ts`, `web/hooks/useRooms.ts`

**Problema:** Ambos os hooks disparam imediatamente no mount, sem esperar qualquer sinal de que a sessão foi verificada. Na primeira renderização após login, podem disparar antes do cookie estar disponível no proxy.

**Alternativa sem contexto de auth:**
Essa mudança só vale a pena se os hooks chegarem a disparar antes da sessão estar pronta. Com o middleware do Next.js protegendo todas as rotas autenticadas, um usuário sem `access_token` é redirecionado antes de chegar às páginas que usam esses hooks. O risco real é baixo.

**Recomendação:** Não implementar agora. Reavaliar se os logs mostrarem fetches antes do cookie existir.

---

## Item B — Eliminar os dois caminhos restantes

**O proxy `apiFetch` já está implementado.** Restam dois pontos que chamam a Render diretamente.

### Avaliação das opções

**Opção 1 (proxy total na Vercel) — RECOMENDADA e já implementada para apiFetch.**

Para Socket.IO e OAuth link, a Opção 1 tem limitações técnicas:
- Socket.IO usa WebSocket — um proxy HTTP não faz upgrade automático de protocolo.
- OAuth link exige navegação do browser para a Render (não é uma chamada fetch).

**Opção 2 (tudo direto na Render)** implicaria desfazer o commit `8169098` e aceitar cookies cross-site (`SameSite=None`). Em 2024+, bloqueio de third-party cookies está sendo expandido (Chrome Privacy Sandbox, Firefox ETP). Não recomendado para um produto novo.

**Recomendação:** Opção 1 com tratamentos específicos para Socket.IO e OAuth link, descritos abaixo.

---

### B1 — OAuth link: intermediário no Next.js

**Arquivos:** `web/app/(app)/perfil/PerfilClient.tsx`, `web/app/api/auth/oauth-link/route.ts` (novo), `api/src/modules/auth/auth.routes.ts`

**Problema:** Links `href="${RENDER}/auth/google?link=1"` navegam direto para a Render. A Render tenta ler `access_token` de `req.cookies`, mas o cookie está no domínio Vercel.

**Solução proposta:**

1. Criar `web/app/api/auth/oauth-link/route.ts` (GET):
   - Lê `access_token` httpOnly do cookie (server-side — tem acesso)
   - Verifica que o token existe e não está vazio
   - Assina um JWT de curta duração (`link_init_token`, 5 min, payload: `{ userId }`) com o mesmo segredo JWT do back-end
   - Redireciona para `${RENDER}/auth/google?link=1&t=<link_init_token>`

2. Alterar `api/src/modules/auth/auth.routes.ts:183-198`:
   - Em vez de ler `req.cookies["access_token"]`, ler `req.query["t"]`
   - Verificar o `link_init_token` com `verifyLink` (ou uma variante específica)
   - Extrair `userId` do token e prosseguir

3. Alterar `web/app/(app)/perfil/PerfilClient.tsx:263,282,476,496`:
   - Substituir `href="${apiUrl}/auth/google?link=1"` por `href="/api/auth/oauth-link?provider=google"`

**Diff resumido — `perfil/PerfilClient.tsx`:**
```diff
- href={`${apiUrl}/auth/google?link=1`}
+ href="/api/auth/oauth-link?provider=google"
- href={`${apiUrl}/auth/discord?link=1`}
+ href="/api/auth/oauth-link?provider=discord"
```

**Motivo:** O Next.js server-side tem acesso ao cookie httpOnly. Emite um token de curta duração que a Render pode verificar sem depender de cookies cross-domain.

**Risco:** Médio. Requer mudança no back-end (novo tipo de token ou reuso de `signLink`). Se o JWT_SECRET não for o mesmo entre front e back, a verificação falha. Requer cuidado na escolha do segredo e expiração.

**Como reverter:** Remover a rota `/api/auth/oauth-link`, restaurar os `href` originais.

---

### B2 — Socket.IO: token de auth via endpoint dedicado

**Arquivos:** `web/lib/socket.ts`, `web/app/api/auth/socket-token/route.ts` (novo), `api/src/socket.ts`

**Problema:** Socket.IO conecta direto na Render com `withCredentials: true`. O `access_token` está no domínio Vercel.

**Solução proposta:**

1. Criar `web/app/api/auth/socket-token/route.ts` (GET):
   - Lê `access_token` do cookie httpOnly (server-side)
   - Retorna `{ token }` em JSON (não httpOnly — o JS do browser precisa ler)
   - Token com validade curta (ex.: 60s) para minimizar janela de exposição

2. Alterar `web/lib/socket.ts`:
   - Antes de conectar, chamar `GET /api/auth/socket-token`
   - Passar o token como `auth: { token }` no construtor do Socket.IO

3. Alterar `api/src/socket.ts`:
   - Verificar `socket.handshake.auth.token` em vez de `socket.handshake.headers.cookie`

**Motivo:** WebSocket não pode usar o proxy HTTP. A alternativa é um token efêmero passado via `auth` no handshake do Socket.IO.

**Risco:** Médio. O token de socket fica em memória no browser (não httpOnly). Janela de exposição pequena (60s). Requer mudança no back-end.

**Como reverter:** Remover a rota `/api/auth/socket-token`, restaurar `withCredentials: true` no socket.

---

## Item C — Cookie residual na Render

**`refresh_token` em `futix.onrender.com` — expira 23/11/2026.**

### Avaliação

Com o proxy ativo, o browser não faz mais chamadas diretas autenticadas à Render (exceto OAuth, que não usa esse cookie). O cookie residual:
- Não é enviado à Vercel (domínio diferente)
- Não interfere com o fluxo atual
- Expira em ~28 dias

**Recomendação:** Não implementar um endpoint de limpeza ativo. Custo e risco não justificam. O cookie expira sozinho.

**Porém:** o logout atual não limpa o cookie da Render. Para evitar novos resíduos no futuro, verificar se `setAuthCookies` será removido do Express (ver Item D). Se for removido, nenhum novo cookie será emitido pela Render e o problema não se repete.

### C1 — Logout: consistência de atributos (baixo risco)

**Arquivo:** `web/app/api/auth/logout/route.ts`

**Trecho atual:**
```ts
response.cookies.set("access_token", "", { httpOnly: true, secure: true, sameSite: "none", maxAge: 0 });
response.cookies.set("refresh_token", "", { httpOnly: true, secure: true, sameSite: "none", maxAge: 0 });
```

**Verificação:** Os cookies foram criados com os mesmos atributos (`httpOnly: true`, `secure: true`, `sameSite: "none"`, sem `domain` explícito). A limpeza usa os mesmos atributos. **Correto — nenhuma mudança necessária.**

---

## Item D — Endurecimento

### D1 — Distinguir token expirado de ausente no back-end

**Arquivo:** `api/src/middlewares/auth.ts`

**Trecho atual:**
```ts
let userId: string;
let sessionVersion: number | undefined;
try {
  ({ userId, sessionVersion } = verifyToken(token));
} catch (err) {
  next(err);
  return;
}
```

**Problema:** `verifyToken` lança um erro genérico de JWT (ex.: `TokenExpiredError`, `JsonWebTokenError`). O `catch` o propaga sem inspecionar o tipo. O error handler retorna `UNAUTHORIZED` para todos os casos.

**Trecho proposto:**
```ts
let userId: string;
let sessionVersion: number | undefined;
try {
  ({ userId, sessionVersion } = verifyToken(token));
} catch (err) {
  const isExpired =
    err instanceof Error && err.name === "TokenExpiredError";
  const authErr = new Error(
    isExpired ? "Sessão expirada." : "Token inválido.",
  ) as Error & { status: number; code: string };
  authErr.status = 401;
  authErr.code = isExpired ? "TOKEN_EXPIRED" : "UNAUTHORIZED";
  next(authErr);
  return;
}
```

**Motivo:** O front pode receber `TOKEN_EXPIRED` e ir direto ao refresh sem tentar detectar pelo conteúdo da mensagem. `UNAUTHORIZED` (token ausente ou inválido) indica ir direto ao login.

**Impacto no front:** `apiFetch` hoje trata qualquer 401 da mesma forma (tenta refresh). Esse código é uma melhoria incremental — o front pode ser ajustado depois para usar o `code` e evitar um refresh inútil quando o token está simplesmente ausente.

**Risco:** Baixo. Muda o `code` na resposta de erro. O comportamento do front não muda imediatamente.

**Como reverter:** Restaurar o `catch` original.

---

### D2 — Remover setAuthCookies do Express (código morto)

**Arquivo:** `api/src/modules/auth/auth.controller.ts:11,17`

**Trecho atual:**
```ts
export async function handleRegister(...) {
  // ...
  setAuthCookies(res, user.id, user.sessionVersion); // keep for backward compat
  // ...
}

export async function handleLogin(...) {
  // ...
  setAuthCookies(res, user.id, user.sessionVersion); // keep for backward compat
  // ...
}
```

**Ação:** Remover as chamadas a `setAuthCookies` em `handleLogin` e `handleRegister`. Verificar se `setAuthCookies` e `clearAuthCookies` ainda são usados em algum outro lugar.

**Motivo:** Os `Set-Cookie` resultantes vão para o servidor Next.js (server-to-server) e são descartados. Código morto que pode confundir. Remover também garante que a Render nunca emita cookies de sessão diretamente, prevenindo novos resíduos.

**Risco:** Baixo. As rotas Next.js que hoje ignoram esses cookies continuarão ignorando.

---

## Ordem de aplicação recomendada

| Ordem | Item | Arquivo(s) | Impacto |
|---|---|---|---|
| 1 | A1 — SWR onErrorRetry | `Providers.tsx` | Para retry infinito de 401/403 |
| 2 | A2 — shared refresh promise | `lib/api.ts` | Evita refreshes concorrentes |
| 3 | D1 — TOKEN_EXPIRED no back | `auth.ts` | Distingue expirado de inválido |
| 4 | D2 — remover setAuthCookies | `auth.controller.ts` | Remove código morto |
| 5 | B1 — OAuth link fix | `perfil/PerfilClient.tsx` + novo route + `auth.routes.ts` | Corrige vínculo OAuth |
| 6 | B2 — Socket.IO auth token | `socket.ts` + novo route + `socket.ts` (back) | Corrige WebSocket auth |

Itens 1 e 2 são independentes entre si e podem ir no mesmo commit.
Itens 3 e 4 são back-end puro e podem ir no mesmo commit.
Itens 5 e 6 requerem mudanças em front e back — commits separados, um por item.

---

## Checklist de testes manuais (para ambiente de preview)

1. **Login limpo:** limpar todos os cookies, fazer login com e-mail/senha. Em Network: `/me` e `/rooms` retornam 200, zero chamadas a `/api/auth/refresh`.
2. **Token expirado:** apagar manualmente o cookie `access_token` (manter `refresh_token`). Recarregar. Deve ocorrer exatamente UM `POST /api/auth/refresh`, seguido de retry com 200. Sem loop.
3. **Sessão encerrada:** apagar ambos os cookies. Tentar acessar `/inicio`. Deve redirecionar para `/entrar` sem loops.
4. **Refreshes concorrentes:** monitorar DevTools ao entrar em `/inicio` pela primeira vez. Máximo de UM `POST /api/auth/refresh` deve aparecer, mesmo com `useMe` + `useRooms` montando ao mesmo tempo.
5. **Logout:** clicar em logout. Em DevTools → Application → Cookies: `access_token` e `refresh_token` do domínio Vercel devem sumir. Log da Render: sem 401 após logout.
6. **Revalidação ao reconectar:** desligar e religar Wi-Fi. Não deve haver rajada de revalidações.
7. **OAuth login (sem conta):** clicar em "Continuar com Google". Fluxo completo de cadastro deve funcionar.
8. **OAuth link (perfil):** *após Item B1 implementado* — clicar em "Conectar Google" no perfil. Deve abrir OAuth e voltar ao perfil com conta vinculada.
9. **Log da Render:** após todos os itens, navegar por 2 minutos sem ver sequências repetidas de 401.
