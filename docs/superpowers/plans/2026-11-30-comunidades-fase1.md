# Comunidades — Fase 1 (núcleo) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Usuários criam comunidades (públicas ou privadas) com Presidente e coordenadores, e criam salas oficiais dentro delas, com entrada controlada e convite individual para quem é de fora.

**Architecture:** Duas tabelas novas (`Community`, `CommunityMember`) e dois campos opcionais em `Room` (`communityId`, `communityEntry`). Um módulo novo `api/src/modules/communities` concentra as regras de comunidade; `rooms`, `members` e `invites` só ganham as checagens de comunidade. No `web`, páginas novas sob `/comunidades` e pequenos acréscimos nas telas de sala.

**Tech Stack:** Prisma 5.22 + Postgres, Express 4, zod (`@fut/shared`), vitest (api), Next.js 15 App Router + SWR + Tailwind v4 (web).

**Spec:** `docs/superpowers/specs/2026-11-30-comunidades-design.md` (este plano cobre só a Fase 1; Fases 2 e 3 terão planos próprios).

## Global Constraints

- `exactOptionalPropertyTypes` está ligado: nunca passar `undefined` explícito a campo opcional (usar spread condicional `...(x ? { k: x } : {})`).
- Arquivos do repo são CRLF; o Edit tolera, scripts de patch devem normalizar `\r\n`.
- **Nunca rodar a suíte inteira do `api`**: `promoteMember.test.ts` apaga o banco de desenvolvimento. Rodar só o arquivo do passo: `pnpm exec vitest run <arquivo>` dentro de `api`.
- Rodar `pnpm exec tsc --noEmit -p .` em `api` e `web` e conferir o **código de saída** antes de cada commit (já quebramos build por ignorar erro de tipo).
- Rotas que alteram dados: `requireAuth` + `requireSameOrigin`, como em `rooms.routes.ts`.
- Mensagens ao usuário em português; erros via `makeError(message, status, code)` (padrão de `rooms.service.ts`).
- Cargos: `PRESIDENT` (Presidente), `COORDINATOR` (Coordenador), `MEMBER` (Membro). Um único Presidente ativo por comunidade.
- Slug do endereço: `/comunidades/<slug>`, gerado do nome, único, imutável.
- Limites (decisão do plano): nome 3–60 caracteres, descrição até 500, até 5 comunidades como Presidente por usuário, até 10 coordenadores por comunidade.
- Só Presidente e coordenadores ativos criam sala com `communityId`.
- Sala de comunidade: `MEMBERS_ONLY` = membro ativo entra direto; `APPROVAL` = membro ativo pede e organizador aprova. Quem não é membro ativo **só entra por convite individual**.
- Comunidade privada: não-membro vê só nome, descrição, selo e "Pedir para entrar".
- Não rodar push sem o usuário pedir; commits ao final de cada tarefa.

## Review Focus

- Presidente tenta sair da comunidade sem transferir o cargo → recusado (`PRESIDENT_MUST_TRANSFER`).
- Dois pedidos simultâneos de entrada, ou aprovação dupla, do mesmo usuário → um único `CommunityMember` ativo, sem erro 500.
- Nome com acentos, emojis, só símbolos ou repetido → slug válido e único (`fut-da-igreja`, `fut-da-igreja-2`); nome sem nenhum caractere aproveitável é recusado.
- Usuário removido da comunidade ou que saiu tenta entrar de novo numa sala `MEMBERS_ONLY` pelo link → recusado; pelo convite individual de organizador → entra.
- Comunidade arquivada ou sala cuja comunidade foi arquivada → não aceita novas salas nem novos pedidos.
- Coordenador tenta remover Presidente ou outro coordenador, ou promover a si mesmo → 403.

---

### Task 1: Modelo de dados e esquemas compartilhados

**Files:**
- Modify: `api/prisma/schema.prisma` (modelos `User`, `Room`, novos modelos e enums)
- Create: `api/prisma/migrations/<timestamp>_add_communities/migration.sql` (gerada por `pnpm exec prisma migrate dev --name add_communities` em `api`)
- Create: `shared/src/schemas/community.ts`
- Modify: `shared/src/index.ts`, `shared/src/schemas/room.ts`, `shared/src/types.ts`

**Interfaces:**
- Produces (Prisma): `Community { id, name, slug @unique, description String?, visibility CommunityVisibility, verified Boolean @default(false), verifiedAt DateTime?, archivedAt DateTime?, createdAt }`; `CommunityMember { id, communityId, userId, role CommunityRole, status CommunityMemberStatus, requestedAt, decidedAt?, decidedById? }` com `@@unique([communityId, userId])` e índice `[communityId, status]`; enums `CommunityVisibility {PUBLIC PRIVATE}`, `CommunityRole {PRESIDENT COORDINATOR MEMBER}`, `CommunityMemberStatus {PENDING ACTIVE REJECTED LEFT REMOVED}`, `CommunityEntry {MEMBERS_ONLY APPROVAL}`; em `Room`: `communityId String?`, `communityEntry CommunityEntry?`, índice `[communityId, status, startsAt]`.
- Produces (shared): `createCommunitySchema {name, description?, visibility}`, `updateCommunitySchema {description?, visibility?}` (nome e slug imutáveis), `CommunityInput` types; `createRoomSchema` ganha `communityId?: string` e `communityEntry?: "MEMBERS_ONLY" | "APPROVAL"`.

- [ ] **Step 1: Write the failing test** — em `shared/src/schemas/community.test.ts`: `createCommunitySchema` rejeita nome com 2 caracteres e com 61; aceita 3 e 60; rejeita `visibility: "SECRET"`; `createRoomSchema` aceita `communityEntry` só quando `communityId` presente (refine).
- [ ] **Step 2: Run** `pnpm exec vitest run src/schemas/community.test.ts` em `shared` (ou o runner que `shared` usar). Expected: FAIL (schema não existe).
- [ ] **Step 3: Implement** os modelos/enums no `schema.prisma`, os schemas zod acima e a migration. Relação `Room.community`, `User.communityMemberships`. Conferir o SQL gerado: só adiciona tabelas/colunas opcionais, nada destrutivo.
- [ ] **Step 4: Run** o teste de `shared` e `pnpm exec prisma generate`. Expected: PASS; `tsc --noEmit` em `api` e `shared` com saída 0.
- [ ] **Step 5: Commit** `feat(api,shared): modelo de comunidades`.

### Task 2: Serviço de comunidade — criar, ler, editar, slug

**Files:**
- Create: `api/src/modules/communities/communities.service.ts`, `api/src/modules/communities/slug.ts`
- Test: `api/src/modules/communities/communities.service.test.ts`, `api/src/modules/communities/slug.test.ts`

**Interfaces:**
- Consumes: Prisma models da Task 1; `makeError` (copiar o helper local como os outros serviços).
- Produces: `slugify(name: string): string` (minúsculo, sem acentos, hífens; lança se vazio); `createCommunity(userId: string, input: CreateCommunityInput): Promise<Community>` (cria a comunidade e o `CommunityMember` PRESIDENT/ACTIVE na mesma transação; slug com sufixo `-2`, `-3` em colisão; limite de 5 como Presidente → `COMMUNITY_LIMIT` 400); `getCommunity(slug: string, userId: string): Promise<CommunityView>` onde `CommunityView = { id, name, slug, description, visibility, verified, myMembership: { role, status } | null, memberCount, upcomingRooms?: RoomSummary[], members?: MemberSummary[] }` (privada + não membro ativo → sem `upcomingRooms`/`members`); `updateCommunity(userId, slug, input)` só Presidente; `archiveCommunity(userId, slug)` só Presidente (`archivedAt = now`).

- [ ] **Step 1: Write the failing tests** — `slugify("Fut da Igreja")==="fut-da-igreja"`, `slugify("Ação & Cia!!")==="acao-cia"`, `slugify("😀😀")` lança; `createCommunity` cria Presidente ativo, gera `fut-da-igreja-2` quando o slug existe, recusa a 6ª comunidade; `getCommunity` de privada para não-membro não traz `members` nem `upcomingRooms`; `updateCommunity` por coordenador → 403 `NOT_PRESIDENT`.
- [ ] **Step 2: Run** `pnpm exec vitest run src/modules/communities` em `api`. Expected: FAIL.
- [ ] **Step 3: Implement** as funções acima (mock de prisma no padrão de `invites.service.test.ts`). Colisão de slug sob concorrência: tentar de novo ao capturar `P2002`.
- [ ] **Step 4: Run** o mesmo comando. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): criar e consultar comunidades`.

### Task 3: Serviço de comunidade — membros e cargos

**Files:**
- Modify: `api/src/modules/communities/communities.service.ts` (ou dividir em `members.ts` se passar de ~400 linhas)
- Test: `api/src/modules/communities/communityMembers.test.ts`

**Interfaces:**
- Produces: `joinCommunity(userId, slug): Promise<{ status: "ACTIVE" | "PENDING" }>` (pública → ACTIVE; privada → PENDING; quem tem `LEFT`/`REJECTED` pode pedir de novo; `REMOVED` não pode e recebe 403 `REMOVED_FROM_COMMUNITY`; comunidade arquivada → 400 `COMMUNITY_ARCHIVED`); `decideRequest(actorId, slug, targetUserId, decision: "APPROVE" | "REJECT")` (Presidente/coordenador; idempotente em decisão repetida); `leaveCommunity(userId, slug)` (Presidente → 400 `PRESIDENT_MUST_TRANSFER`); `removeMember(actorId, slug, targetUserId)` (coordenador só remove MEMBER; Presidente remove MEMBER ou COORDINATOR); `setCoordinator(actorId, slug, targetUserId, on: boolean)` só Presidente, máximo 10 (`COORDINATOR_LIMIT`); `transferPresidency(actorId, slug, targetUserId)` só Presidente, alvo precisa estar ACTIVE, o antigo Presidente vira COORDINATOR, tudo numa transação. Emite `community:requested` ao canal pessoal `user:{id}` de cada Presidente/coordenador (mesmo mecanismo de `announceDecision` em `members.service.ts`).

- [ ] **Step 1: Write the failing tests** — pública entra ACTIVE; privada fica PENDING; duas chamadas seguidas de `joinCommunity` não criam duplicado (usa o `@@unique`); `REMOVED` não volta; Presidente não sai; coordenador removendo coordenador → 403; coordenador promovendo a si mesmo → 403; 11º coordenador → 400; `transferPresidency` deixa exatamente um PRESIDENT; aprovar duas vezes o mesmo pedido não dá erro.
- [ ] **Step 2: Run** `pnpm exec vitest run src/modules/communities/communityMembers.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** com `prisma.$transaction` e `upsert`/`updateMany` condicional para as corridas; usar `withSerializationRetry` de `lib/retry.ts` onde houver transação serializável.
- [ ] **Step 4: Run** o mesmo comando. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): membros, cargos e pedidos de entrada da comunidade`.

### Task 4: Rotas e controladores de comunidade

**Files:**
- Create: `api/src/modules/communities/communities.routes.ts`, `api/src/modules/communities/communities.controller.ts`
- Modify: `api/src/app.ts` (registrar `communitiesRouter`)
- Test: `api/src/modules/communities/communities.routes.test.ts` (padrão supertest/mocks já usado em `rejectForeignOrigin.test.ts`, se não houver, testar os controladores com `req/res` simulados)

**Interfaces:**
- Produces (todas com `requireAuth`; as que alteram dados também com `requireSameOrigin`): `POST /communities`, `GET /communities` (as minhas, status ACTIVE/PENDING), `GET /communities/:slug`, `PATCH /communities/:slug`, `DELETE /communities/:slug` (arquiva), `POST /communities/:slug/join`, `POST /communities/:slug/leave`, `GET /communities/:slug/requests` (staff), `POST /communities/:slug/requests/:userId/(approve|reject)`, `DELETE /communities/:slug/members/:userId`, `PUT|DELETE /communities/:slug/coordinators/:userId`, `POST /communities/:slug/transfer` body `{ userId }`. Corpos validados com os schemas de `@fut/shared`.

- [ ] **Step 1: Write the failing test** — sem cookie → 401; POST com `Origin` estranho → 403 `FORBIDDEN_ORIGIN`; `POST /communities` com nome curto → 400; fluxo feliz retorna 201 com `slug`.
- [ ] **Step 2: Run** `pnpm exec vitest run src/modules/communities/communities.routes.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** controladores finos que só chamam o serviço e convertem erros no padrão do projeto.
- [ ] **Step 4: Run** o teste e `tsc --noEmit` em `api`. Expected: PASS, saída 0.
- [ ] **Step 5: Commit** `feat(api): rotas de comunidades`.

### Task 5: Salas dentro da comunidade (criação, entrada, convite)

**Files:**
- Modify: `api/src/modules/rooms/rooms.service.ts` (`createRoom`, `getRoom`, `updateRoom`), `api/src/modules/members/members.service.ts` (`joinRoom`), `api/src/modules/invites/invites.service.ts` (`useInvite`, criação do convite)
- Test: `api/src/modules/rooms/rooms.service.test.ts`, `api/src/modules/members/members.service.test.ts`, `api/src/modules/invites/invites.service.test.ts` (acrescentar casos)

**Interfaces:**
- Consumes: modelos da Task 1; `CommunityMember` ativo/cargo.
- Produces: `createRoom` aceita `communityId` e `communityEntry`; exige Presidente/coordenador ACTIVE e comunidade não arquivada (`NOT_COMMUNITY_STAFF` 403, `COMMUNITY_ARCHIVED` 400); grava `requireApproval = (communityEntry === "APPROVAL")`, sem `communityEntry` o padrão é `APPROVAL`. `RoomDetail` ganha `community: { id, name, slug, verified } | null`. `joinRoom` em sala de comunidade: não membro ativo → 403 `COMMUNITY_MEMBERS_ONLY` (mensagem: "Esta sala é só para membros da comunidade. Peça um convite a um organizador."); membro ativo segue as regras atuais. `useInvite` em sala de comunidade aceita qualquer usuário: `MEMBERS_ONLY` → entra direto (vaga/espera); `APPROVAL` → PENDING. `updateRoom` permite trocar `communityEntry` e mantém `requireApproval` sincronizado.

- [ ] **Step 1: Write the failing tests** — membro comum cria sala com `communityId` → 403; coordenador cria → sala com `communityId` e `requireApproval` coerente; `joinRoom` de não-membro em `MEMBERS_ONLY` → 403; membro ativo em `MEMBERS_ONLY` fica CONFIRMED; usuário `REMOVED` da comunidade em `joinRoom` → 403, mas `useInvite` o aceita; comunidade arquivada → criar sala recusado; sala avulsa continua idêntica (regressão).
- [ ] **Step 2: Run** `pnpm exec vitest run src/modules/rooms/rooms.service.test.ts src/modules/members/members.service.test.ts src/modules/invites/invites.service.test.ts`. Expected: FAIL nos casos novos.
- [ ] **Step 3: Implement** as checagens; ler a comunidade/membership dentro da mesma transação/lock que já protege a entrada (`roomTransaction`, `lockRoomRow`) para não abrir corrida.
- [ ] **Step 4: Run** os mesmos arquivos e `tsc --noEmit`. Expected: PASS (casos antigos e novos), saída 0.
- [ ] **Step 5: Commit** `feat(api): salas oficiais da comunidade com entrada controlada`.

### Task 6: Web — comunidades (lista, criar, página, gestão)

**Files:**
- Create: `web/app/(app)/comunidades/page.tsx` (minhas comunidades + botão criar), `web/app/(app)/comunidades/criar/page.tsx`, `web/app/(app)/comunidades/[slug]/page.tsx`, `web/app/(app)/comunidades/[slug]/gerenciar/GerenciarClient.tsx` (e `page.tsx`), `web/hooks/useCommunities.ts` (`useCommunities()`, `useCommunity(slug)`), `web/components/domain/CommunityBadge.tsx` (nome + espaço reservado para o selo da Fase 3)
- Modify: `web/lib/keys.ts` (chaves SWR), navegação inferior/início para chegar em `/comunidades`

**Interfaces:**
- Consumes: rotas da Task 4; `ConfirmSheet`, `BottomSheet`, `useRoomEvents`-style polling (SWR `refreshInterval` 10 s nas telas de gestão), `DateTimeField` já existente.
- Produces: página pública `/comunidades/[slug]` (nome, descrição, contagem, botão "Entrar" ou "Pedir para entrar", lista de salas abertas para quem pode ver); tela de gestão com pedidos, membros, coordenadores, transferir presidência e arquivar, tudo com `ConfirmSheet` nas ações destrutivas e `toast` nos erros.

- [ ] **Step 1:** Implementar `useCommunities`/`useCommunity` e a lista.
- [ ] **Step 2:** Implementar criar comunidade (nome, descrição, público/privado) com aviso de que o endereço (slug) não muda.
- [ ] **Step 3:** Implementar a página da comunidade (visão pública vs. membro) e a gestão.
- [ ] **Step 4: Verify** `pnpm exec tsc --noEmit -p .` em `web` (saída 0) e conferir no navegador local: criar comunidade pública, entrar com outra conta, criar privada, pedir entrada, aprovar, promover coordenador, transferir presidência.
- [ ] **Step 5: Commit** `feat(web): comunidades — criar, página e gestão`.

### Task 7: Web — criar sala na comunidade e telas de sala

**Files:**
- Modify: `web/app/(app)/salas/criar/page.tsx` (seletor "Onde criar": Sala avulsa / comunidades em que sou staff; ao escolher comunidade aparece "Entrada": Só membros / Aprovar pedidos), `web/app/(app)/salas/[id]/page.tsx` (faixa "Sala oficial de <comunidade>" com `CommunityBadge`), `web/app/(app)/salas/[id]/entrar/EntrarPageClient.tsx` (mensagem para quem não é membro da comunidade, com link para a página dela), `web/app/(app)/salas/[id]/ajustes/AjustesClient.tsx` (trocar entrada), `web/app/(app)/convite/*` (nada muda no fluxo; só garantir que funciona para não-membro)

**Interfaces:**
- Consumes: `useCommunities()` da Task 6; `RoomDetail.community` e erro `COMMUNITY_MEMBERS_ONLY` da Task 5.

- [ ] **Step 1:** Seletor de comunidade e modo de entrada no formulário de criar sala, enviando `communityId`/`communityEntry`.
- [ ] **Step 2:** Faixa de sala oficial e tratamento do erro `COMMUNITY_MEMBERS_ONLY` na tela de entrar.
- [ ] **Step 3:** Troca do modo de entrada em Ajustes.
- [ ] **Step 4: Verify** `tsc` em `web` (saída 0) e no navegador: coordenador cria sala na comunidade; membro entra direto em "Só membros"; de fora vê a mensagem e entra só com convite individual; sala avulsa segue igual.
- [ ] **Step 5: Commit** `feat(web): salas oficiais da comunidade`.

### Task 8: Verificação final da fase

- [ ] **Step 1:** `pnpm exec vitest run` apenas nos arquivos novos/alterados do `api` (nunca a suíte inteira).
- [ ] **Step 2:** `tsc --noEmit` em `shared`, `api` e `web`, todos com saída 0; `pnpm --filter api build` e `pnpm --filter web build` passam (Render e Vercel quebraram por isso antes).
- [ ] **Step 3:** Roteiro manual completo em localhost (dois usuários + um organizador): sala avulsa, comunidade pública e privada, os três cargos, sala `MEMBERS_ONLY` e `APPROVAL`, convite individual de fora.
- [ ] **Step 4:** Perguntar ao usuário antes de qualquer push.
