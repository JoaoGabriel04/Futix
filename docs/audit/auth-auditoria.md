# Auditoria de Auth — Futix

Data: 2026-10-26
Escopo: loop infinito de 401, cookies cross-domain, lacunas remanescentes.

---

## Fluxo real (após commit 049b235)

```
Navegador (futixgame.vercel.app)
│
├─ apiFetch("/me") → fetch("/api/proxy/me")         [mesmo domínio → cookies Vercel enviados]
│    └─ Next.js proxy lê cookie access_token (httpOnly, Vercel)
│         └─ fetch("https://futix.onrender.com/me", Cookie: access_token=...)
│              └─ Express requireAuth → req.cookies["access_token"] → OK ✓
│
├─ Login → POST /api/auth/login (Next.js)
│    └─ server-to-server → Express → tokens em JSON
│         └─ Next.js seta access_token + refresh_token no domínio Vercel ✓
│
├─ Refresh (em 401) → POST /api/auth/refresh (Next.js)
│    └─ lê refresh_token (Vercel) → server-to-server → Express → novos cookies Vercel ✓
│
├─ OAuth login → href="${RENDER}/auth/google"
│    └─ browser navega para Render → callback → link token → GET /auth/callback
│         └─ Next.js troca token → seta cookies Vercel ✓
│
├─ OAuth link (perfil) → href="${RENDER}/auth/google?link=1"
│    └─ Render lê req.cookies["access_token"]
│         cookie está no domínio Vercel, browser NÃO envia → 401 ✗  [BUG SEPARADO]
│
└─ Socket.IO → io("https://futix.onrender.com", { withCredentials: true })
     └─ browser envia cookies do domínio Render → access_token não existe lá → falha ✗ [BUG SEPARADO]
```

---

## Achados

### A — Loop infinito de 401 (causa raiz — corrigida no commit 049b235)

**A1 — Antes do fix: dois domínios, um cookie**
- `apiFetch` chamava `${NEXT_PUBLIC_API_URL}${path}` (Render) com `credentials: "include"`
- `access_token` estava no domínio Vercel — browser não o enviava à Render
- Express `/me` e `/rooms` sempre retornavam 401
- Refresh em `/api/auth/refresh` (Next.js) sempre retornava 200 (cookie Vercel presente)
- `apiFetch` via `refreshRes.ok === true` → retry → 401 → loop sem fim
- Confirmado: commit `8169098` (23/10) migrou os cookies da Render para a Vercel mas não migrou os fetches autenticados

**A2 — Após o fix: proxy correto**
- `web/app/api/proxy/[...path]/route.ts`: proxy catch-all server-side
- `web/lib/api.ts:20`: `fetch("/api/proxy${path}")` — mesmo domínio, cookie enviado
- Proxy lê `access_token` httpOnly e o repassa como `Cookie: access_token=...` para a Render
- `web/middleware.ts:3`: `/api/proxy` adicionado ao `PUBLIC_PATHS` — sem redirect 307 no lugar de 401

### B — Loop não totalmente estancado no apiFetch (risco remanescente)

**B1 — `web/lib/api.ts:34-47` — sem shared refresh promise**
Uma por chamada de `apiFetch`. Se `useMe` e `useRooms` montam ao mesmo tempo e ambos recebem 401, os dois disparam `POST /api/auth/refresh` de forma independente. Com refresh token rotation, o segundo pode falhar se o primeiro já rotacionou o token.

**B2 — `web/lib/api.ts:34` — guard ineficaz**
Guard `path !== "/auth/refresh"` só protege se `apiFetch("/auth/refresh")` for chamado — o que não acontece. A chamada de refresh vai direto para `fetch("/api/auth/refresh")`. O guard é inofensivo mas não faz o que o comentário diz.

### C — SWR sem limite de retry (risco remanescente)

**C1 — `web/components/Providers.tsx:9-16` — configuração incompleta**
```
revalidateOnFocus: false    ← ok
keepPreviousData: true      ← ok
dedupingInterval: 5000      ← ok
shouldRetryOnError:         ← não definido → padrão true
onErrorRetry:               ← não definido → padrão: backoff exponencial sem limite
errorRetryCount:            ← não definido → padrão: indefinido (retenta para sempre)
revalidateOnReconnect:      ← não definido → padrão true
```
SWR retenta qualquer erro (inclusive 401 e 403) indefinidamente. Com o proxy funcionando, um 401 persistente ainda vai acumular chamadas via backoff antes de o redirect do `apiFetch` acontecer.

**C2 — `web/hooks/useMe.ts:20` e `web/hooks/useRooms.ts:27` — chave nunca null**
SWR dispara imediatamente no mount sem esperar a sessão estar resolvida.

### D — Pontos com chamada direta à Render (bugs separados)

**D1 — OAuth link: `web/app/(app)/perfil/PerfilClient.tsx:263,282,476,496` — CONFIRMADO, quebrado**
Links `href="${RENDER}/auth/google?link=1"` navegam para a Render.
`api/src/modules/auth/auth.routes.ts:184`: Express lê `req.cookies["access_token"]`.
Cookie está no domínio Vercel → browser não envia → 401.
Vinculação de conta OAuth não funciona em produção.

**D2 — Socket.IO: `web/lib/socket.ts:13` — CONFIRMADO, quebrado**
`io("https://futix.onrender.com", { withCredentials: true })`
`access_token` está no domínio Vercel, não na Render.
WebSocket não passa pelo proxy HTTP. Autenticação falha.

### E — Logout incompleto

**E1 — `web/app/api/auth/logout/route.ts:4-8` — cookie residual não limpo**
Limpa `access_token` e `refresh_token` do domínio Vercel. Correto para os cookies atuais.
Não limpa `refresh_token` residual do domínio Render (expira 23/11/2026).
Para limpar, seria necessária uma chamada direta a `POST https://futix.onrender.com/auth/logout`.

**E2 — Origem do cookie residual — CONFIRMADO por git**
Commit `8169098` (23/10/2026) migrou os cookies da Render para a Vercel.
Antes disso, Express chamava `setAuthCookies(res)` diretamente no browser.
O `refresh_token` na Render é resíduo desse período. Inofensivo com o proxy ativo.

### F — Back-end: sem distinção de erro

**F1 — `api/src/middlewares/auth.ts` — 401 para tudo**
Retorna `UNAUTHORIZED` tanto para "sem token" quanto para "token expirado" (JWT lança internamente, catch propaga sem código próprio). O front não consegue distinguir os casos sem tentar um refresh.

**F2 — `api/src/modules/auth/auth.controller.ts:11,17` — setAuthCookies redundante**
`handleLogin` e `handleRegister` ainda chamam `setAuthCookies(res, ...)`.
Os `Set-Cookie` resultantes vão para o servidor Next.js (server-to-server), não para o browser.
O Next.js ignora esses headers e emite os próprios. Código morto, sem risco.

### G — CORS e segurança

**G1 — `api/src/app.ts:24-27` — CONFIRMADO, correto**
`cors({ origin: env.WEB_URL, credentials: true })` — origin explícito, sem wildcard.

**G2 — `api/src/middlewares/error.ts:22` — CONFIRMADO, seguro**
Logs de 4xx não expõem tokens ou valores de cookies.

---

## Riscos de segurança encontrados

| # | Severidade | Descrição | Arquivo |
|---|---|---|---|
| 1 | Alta | OAuth link quebrado — usuário recebe 401 ao tentar vincular conta | `perfil/PerfilClient.tsx:263` |
| 2 | Alta | Socket.IO sem auth em produção | `lib/socket.ts:13` |
| 3 | Baixa | Cookie residual `refresh_token` na Render não é limpo no logout | `api/auth/logout/route.ts` |
| 4 | Baixa | SWR retenta 401 indefinidamente (backoff) | `Providers.tsx:9` |
| 5 | Baixa | Refreshes concorrentes sem shared promise | `lib/api.ts:35` |
| 6 | Info | `setAuthCookies` no Express é código morto mas inofensivo | `auth.controller.ts:11` |
