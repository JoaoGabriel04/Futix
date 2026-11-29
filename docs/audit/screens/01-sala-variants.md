# Audit Group 1 — Sala page variants

Figma file: `0321OSdaqpTOfpi4Rh0Mec`

---

## 05 — Sala (visitante)
**Rota:** `/salas/[id]`
**Nó Figma:** 6:129
**Arquivo principal:** `web/app/(app)/salas/[id]/page.tsx`

### Divergências compartilhadas (afetam 05, 05d e 05e)

| # | Área | Divergência | Severidade | Arquivo:Linha |
|---|------|-------------|------------|---------------|
| S1 | Header | Figma: `←` `"Sala"` (estático) + share icon à direita. Impl: `←` `{room.title}` + `<Badge>` de status + botões Gestão, Ajustes, Sortear no mesmo header. | ALTA | page.tsx:115–155 |
| S2 | Header | Share icon (`<Share2>` ou similar) ausente | MÉDIA | page.tsx:115–155 |
| S3 | Título da sala | Room title deve ser `<h1>` abaixo do header (ex: "Racha de Sábado"). Atualmente o título está no header com `flex-1 truncate`, sem secção própria. | ALTA | page.tsx:124 |
| S4 | Linhas de detalhe | Figma: 4 linhas com ícones — (1) calendar + data/hora, (2) location + local, (3) people icon + "N de M vagas na linha · X restantes", (4) people icon + "N de M vagas de goleiro". Impl: apenas 2 linhas (MapPin + local, Clock + data/hora). | ALTA | page.tsx:158–167 |
| S5 | Ícone de data/hora | Figma usa ícone de calendário; impl usa `<Clock>`. | MÉDIA | page.tsx:163 |
| S6 | Progress bar | Figma: 1 barra de progresso (linha). Impl: 2 barras quando `goalkeeperSlots > 0`. | ALTA | page.tsx:180–189 |
| S7 | Tabs | Figma: segmented control (pílula preenchida no item ativo, bg-bg-raised no container). O componente `<SegmentedControl>` já existe em `components/ui/SegmentedControl.tsx` e tem o estilo correto. Impl: Radix `<Tabs>` com underline (`border-b border-border-default`). | ALTA | page.tsx:267–292 |
| S8 | Labels das abas | Figma: "Linha · 11", "Goleiros · 1/2", "Espera · 2". Impl: "Linha", "Goleiros", "Espera" (sem contagem). | MÉDIA | page.tsx:273–278 |
| S9 | Player rows | Figma: cada row dentro de um card com `bg-bg-surface` + borda + radius. Impl: rows sem container de card. | MÉDIA | page.tsx:294–344 |
| S10 | Subtitle "—" | `posicao ?? "—"` exibe `"—"` quando `preferredPosition` é null. Figma nunca mostra traço. | MÉDIA | page.tsx:303, 320, 337 |
| S11 | "Convidado de X" | Figma mostra "Convidado de Carlos" como subtitle de membros convidados. O campo `invitedBy` não existe em `RoomMemberSummary` (hook `useRoom.ts:6–20`). Requer adição no backend e no tipo. | ALTA | useRoom.ts:6–20 / page.tsx:303 |
| S12 | Footer | Figma: botão CTA fixo no rodapé (`position: fixed bottom-0 left-0 right-0`), fora do scroll. Impl: botão inline no fluxo de conteúdo, só para visitante. | ALTA | page.tsx:223–232 |

### Divergências específicas — Visitante

| # | Área | Divergência | Severidade | Arquivo:Linha |
|---|------|-------------|------------|---------------|
| V1 | Footer label | Botão diz "Entrar na sala" → Figma: "Pedir para entrar" | ALTA | page.tsx:229 |

---

## 05d — Sala (organizador)
**Rota:** `/salas/[id]` (com `myMember.role === "ORGANIZER"`)
**Nó Figma:** 53:526

### Divergências específicas — Organizador
*(Divergências S1–S12 também se aplicam)*

| # | Área | Divergência | Severidade | Arquivo:Linha |
|---|------|-------------|------------|---------------|
| O1 | Badge de role | Figma: badge "Organizador" (verde, inline ao lado do título da sala, abaixo do header). Ausente na impl. | ALTA | page.tsx (entre header e info section) |
| O2 | Footer | Figma: footer fixo com dois botões — "Gerenciar sala" (Primary) + "Convidar amigo" (Secondary). Impl: sem footer para organizador. | ALTA | page.tsx |
| O3 | Botões no header | Os botões Gestão, Ajustes (e Sortear) estão no header. Figma não tem nenhum botão no header da sala. Gestão pertence à tela de Gestão. | ALTA | page.tsx:126–154 |

---

## 05e — Sala (confirmado)
**Rota:** `/salas/[id]` (com `myMember.status === "CONFIRMED"`)
**Nó Figma:** 53:592

### Divergências específicas — Confirmado
*(Divergências S1–S12 também se aplicam)*

| # | Área | Divergência | Severidade | Arquivo:Linha |
|---|------|-------------|------------|---------------|
| C1 | Badge de role | Figma: badge "Confirmado" (verde, inline ao lado do título da sala). Ausente. | ALTA | page.tsx |
| C2 | Footer | Figma: footer fixo com "Sair da sala" (label vermelho/danger, botão destrutivo). Impl: sem footer para membro confirmado. | ALTA | page.tsx |

---

## 05b — Escolher função
**Rota:** `/salas/[id]/entrar`
**Nó Figma:** 15:234
**Arquivo principal:** `web/app/(app)/salas/[id]/entrar/EntrarPageClient.tsx`

### Divergências

| # | Área | Divergência | Severidade | Arquivo:Linha |
|---|------|-------------|------------|---------------|
| 1 | Header title | "Entrar na Sala" → Figma: "Pedir para entrar" | MÉDIA | EntrarPageClient.tsx:54 |
| 2 | Heading principal | Figma: `<h1>` "Como você vai jogar?" abaixo do header. Ausente. | ALTA | EntrarPageClient.tsx |
| 3 | Contexto da sala | Figma: subtítulo com nome da sala + data/hora ("Racha de Sábado · Sáb, 25 out · 16:00") abaixo do heading. Ausente. | MÉDIA | EntrarPageClient.tsx |
| 4 | Layout dos role cards | Figma: dois cards empilhados em coluna (full-width). Impl: `grid-cols-2` (lado a lado). | ALTA | EntrarPageClient.tsx:61 |
| 5 | RoleCard description | Figma: cada card tem descrição textual + contagem de vagas ("Entra no sorteio dos times. 5 vagas restantes."). `<RoleCard>` não tem prop `description`. | ALTA | RoleCard.tsx (sem prop description) / EntrarPageClient.tsx:62–79 |
| 6 | Info box | Figma: caixa cinza ao final com "Você escolhe uma função por sala. O organizador vê sua escolha ao avaliar o pedido." Ausente. | MÉDIA | EntrarPageClient.tsx |
| 7 | Footer label | Botão "Confirmar" → Figma: "Enviar pedido" | MÉDIA | EntrarPageClient.tsx:101 |
| 8 | Footer posição | Botão inline no fluxo → deve ser footer fixo na base. | ALTA | EntrarPageClient.tsx:95–104 |

---

## 05c — Função lotada
**Rota:** `/salas/[id]/entrar` (quando a função escolhida tem vagas esgotadas)
**Nó Figma:** 17:269
**Arquivo principal:** `web/app/(app)/salas/[id]/entrar/EntrarPageClient.tsx`

### Divergências
*(Todos os itens de 05b também se aplicam)*

| # | Área | Divergência | Severidade | Arquivo:Linha |
|---|------|-------------|------------|---------------|
| 1 | Estado vagas esgotadas | EntrarPageClient não recebe nem verifica a contagem de vagas por função. Figma mostra texto diferente no card quando vagas estão cheias: "Vagas esgotadas: você vai para a lista de espera." Lógica ausente. | ALTA | EntrarPageClient.tsx (sem acesso a lineSlots/goalkeeperSlots) |
| 2 | Footer label | Quando linha está lotada, botão deve ser "Entrar na lista de espera". Impl sempre "Confirmar". | ALTA | EntrarPageClient.tsx:101 |
| 3 | Info box (lotada) | Texto muda: "Se alguém sair, o organizador pode chamar você da lista de espera. A função vale só para esta sala." Não implementado. | MÉDIA | EntrarPageClient.tsx |

---

## Componentes compartilhados com problema de raiz

| Componente | Problema | Telas afetadas |
|---|---|---|
| `<RoleCard>` | Falta prop `description?: string` para texto explicativo abaixo do label | 05b, 05c |
| `PlayerRow` (via page) | Fallback `posicao ?? "—"` exibe "—"; deve omitir ou resolver para "Convidado de X" | 05, 05d, 05e |
| `useRoom.ts` / API | `RoomMemberSummary` não tem `invitedBy` — subtítulo "Convidado de X" não é possível | 05, 05d, 05e |
| Tela de sala (`page.tsx`) | Usa Radix `<Tabs>` com underline em vez de `<SegmentedControl>` já existente | 05, 05d, 05e |
| Tela de sala (`page.tsx`) | Header sobrecarregado com room.title + Badge + botões de ação (Gestão, Ajustes, Sortear) — deve ser apenas ← + "Sala" + share icon | 05, 05d, 05e |
| Tela de sala (`page.tsx`) | Footer fixo ausente em todas as variantes de role | 05, 05d, 05e |

---

## Resumo

| Severidade | Quantidade |
|---|---|
| ALTA | 20 |
| MÉDIA | 11 |
| BAIXA | 0 |

**Total: 31 divergências em 5 variantes de tela.**

As ALTA são sistêmicas: layout do header, ausência de footer fixo, tabs estilo errado, progress bar dupla, estado de vagas esgotadas não implementado e ausência de CTAs corretas por role. Muitas são causadas por 2–3 mudanças de raiz na `page.tsx` e na `EntrarPageClient.tsx`.
