# Relatório de Auditoria — Fidelidade Visual ao Figma

> Data: 2026-10-24  
> Arquivo Figma: `0321OSdaqpTOfpi4Rh0Mec`  
> Método: Figma get_design_context + get_screenshot vs leitura de código (Next.js 15 App Router)  
> Status dos grupos: 1 ✅ 2 ✅ 3 ✅ 4 ⚠️ parcial 5 ✅  
> Detalhes completos em `.superpowers/audit/0N-*.md`

---

## Resumo por Severidade

| Grupo | Telas | ALTA | MÉDIA | BAIXA | Total | Status |
|-------|-------|------|-------|-------|-------|--------|
| 1 — Sala variants | 05, 05b, 05c, 05d, 05e | 20 | 11 | 0 | 31 | ✅ Figma |
| 2 — Auth + Início | 01, 02a, 02b, 03, 04b | 10 | 10 | 7 | 27 | ✅ Figma |
| 3 — Gestão + Ajustes | 06, 06b, 06c, 06d, 06e | 8 | 6 | 4 | 18 | ✅ Figma |
| 4 — Sorteio + outros | 07, 07b, 08, 09–14 | 1 | 5+ | 4 | 10+ | ⚠️ código |
| 5 — Desktop + Landing | D1–D5, L1, L2 | 8 | 5 | 9 | 22 | ✅ Figma |
| **Total confirmado** | | **47** | **37** | **24** | **108+** | |

> ⚠️ Telas 09–14 e 07/08 precisam de verificação Figma (rate limit atingido durante auditoria).

---

## Divergências ALTA — lista completa

### Grupo 1 — Sala page (page.tsx + EntrarPageClient.tsx)

| # | Código | Área | Divergência |
|---|--------|------|-------------|
| S1 | 05/05d/05e | Header | room.title + Badge + 3 botões no header → deve ser somente `←` + "Sala" + share icon |
| S3 | 05/05d/05e | Título | Room title está no header em vez de ter secção própria abaixo |
| S4 | 05/05d/05e | Detalhe | 2 linhas (MapPin + Clock) em vez de 4 (calendar data/hora, location, vagas linha c/ ícone person, vagas goleiro c/ ícone person) |
| S6 | 05/05d/05e | Progress | 2 barras de progresso em vez de 1 (linha apenas) |
| S7 | 05/05d/05e | Tabs | Radix Tabs underline em vez de `<SegmentedControl>` já existente |
| S11 | 05/05d/05e | Subtítulo | Campo `invitedBy` ausente na API/tipo — "Convidado de X" impossível |
| S12 | 05/05d/05e | Footer | Footer fixo por papel ausente em todas as variantes |
| V1 | 05 | Footer label | "Entrar na sala" → "Pedir para entrar" |
| O1 | 05d | Badge de role | Badge "Organizador" (verde) ao lado do título ausente |
| O2 | 05d | Footer | Footer org: "Gerenciar sala" (Primary) + "Convidar amigo" (Secondary) ausentes |
| O3 | 05d | Header | Botões Gestão/Ajustes/Sortear no header em vez de na tela de Gestão |
| C1 | 05e | Badge de role | Badge "Confirmado" (verde) ausente |
| C2 | 05e | Footer | "Sair da sala" danger ausente |
| E2 | 05b | Heading | `<h1>` "Como você vai jogar?" abaixo do header ausente |
| E4 | 05b | Layout | RoleCards em `grid-cols-2` → devem ser coluna única full-width |
| E5 | 05b | RoleCard | Falta prop `description` no componente para mostrar vagas restantes + texto explicativo |
| E8 | 05b | Footer | Botão inline → deve ser footer fixo |
| F1 | 05c | Estado | EntrarPageClient não verifica vagas por função — sem lógica de "lista de espera" |
| F2 | 05c | Footer | Botão não muda para "Entrar na lista de espera" quando função lotada |

### Grupo 2 — Auth + Início

| # | Código | Área | Divergência |
|---|--------|------|-------------|
| A1 | 02b | Layout | Card centralizado em vez de tela cheia com back navigation |
| A2 | 02b | Navegação | Sem back arrow + header "Complete seu perfil" |
| A3 | 02b | Posição preferida | Input texto livre em vez de chip selector (Goleiro / Defensor / Meia / Atacante) |
| B1 | 03 | Header | Sem back arrow + "Sala" como título de navegação |
| B2 | 03 | Ícone | Clock laranja 80px em vez de Hourglass verde 96px com bg-accent-subtle |
| B3 | 03 | Badge | Badge "Pendente" (warning) ausente |
| B4 | 03 | Card | Card info da sala (título + data/hora + local + RoleChip "Você entra como") ausente |
| B5 | 03 | CTA | Botão "Avisar organizador no WhatsApp" (Secondary) ausente |
| B6 | 03 | CTA | Botão "Cancelar pedido" (Ghost) ausente |
| C1 | 04b | Saudação | data atual + "Fala, [nome]" (22px bold) ausentes; implementação usa "Início" heading |
| C2 | 04b | Hero card | Card "SUA PRÓXIMA PARTIDA" (bg-accent-default, verde) completamente ausente |

### Grupo 3 — Gestão + Ajustes

| # | Código | Área | Divergência |
|---|--------|------|-------------|
| G1 | 06 | Tabs estilo | Radix underline em vez de SegmentedControl (pill/capsule) |
| G2 | 06 | Tabs labels | "Aguardando/Confirmados/Espera" em vez de "Solicitações · N / Jogadores / Ajustes" |
| G3 | 06 | Stats cards | 3 cartões no topo (Linha X/Y · Goleiros X/Y · Pedidos N accent) ausentes |
| G4 | 06 | Cabeçalho seção | "Aguardando aprovação" + "X vagas livres" ausentes antes dos cards |
| G5 | 06 | ApprovalCard | Subtítulo "Indicado por X · há N min" ausente (requer campo de origem + createdAt na API) |
| G7 | 06 | Estrutura | Figma: "Ajustes" é a 3ª aba dentro de /gestao. Implementação: /ajustes é rota separada |
| J1 | 06b | Header/rota | "Ajustes da sala" em rota separada em vez de aba "Ajustes" dentro da Gestão |
| J4 | 06b | Toggle | Toggle "Travar sala" ausente na aba Ajustes |

### Grupo 5 — Desktop + Landing

| # | Código | Área | Divergência |
|---|--------|------|-------------|
| D1a | D1 | Header | Nenhum header fixo no desktop (AppHeader é lg:hidden) |
| D1b | D1 | Título | "Salas abertas" no Figma; implementação usa "Início" |
| D1c | D1 | Header data | Data atual ("Terça, 20 de outubro") ausente |
| D1d | D1 | Busca | Campo "Buscar sala ou jogador" no desktop ausente |
| D1e | D1 | Hero card | "SUA PRÓXIMA PARTIDA" com stats ausente (mesmo que 04b) |
| D1f | D1 | Grid | Figma: 2 colunas no desktop; implementação: coluna única max-w-2xl |
| D2a | D2 | Layout | Figma: 2 colunas (aprovações + ajustes side by side); implementação: tabs coluna única |
| D2b | D2 | Painel direito | Formato/Regras/Co-orgs ficam em /ajustes; Figma os mostra inline no desktop |
| D2c | D2 | Botões | "Travar sala" (Secondary) + "Sortear times" (Primary) no header desktop ausentes |
| D2d | D2 | Seções | Figma não usa tabs: aprovações + confirmados visíveis simultaneamente |

---

## Componentes compartilhados a criar ou corrigir

| Componente | Ação | Telas afetadas |
|-----------|------|----------------|
| `<PositionChipSelector>` | **Criar** — chips horizontais selecionáveis (Goleiro/Defensor/Meia/Atacante) com estado selected, pill, `rounded-full` | 02b, EntrarPageClient |
| `RoleCard` — prop `description` | **Adicionar** — texto explicativo + contagem de vagas abaixo do label | 05b, 05c, salas/criar |
| API `invitedBy` em `RoomMemberSummary` | **Backend + tipo** — adicionar campo de quem convidou para subtítulo "Convidado de X" | 05, 05d, 05e |
| Sala `page.tsx` — header completo | **Refatorar** — remover room.title, Badge, botões do header; estrutura nova com share icon | 05, 05d, 05e |
| Sala `page.tsx` — footer fixo por papel | **Criar** — 3 variantes: visitante, confirmado, org/co-org | 05, 05b, 05c, 05d, 05e |
| Stats cards em Gestão | **Criar** — 3 mini-cards no topo (Linha X/Y, Goleiros X/Y, Pedidos N) | 06, D2 |
| ApprovalCard — origem + tempo | **Atualizar** — subtítulo "Indicado por X · há N min" (requer campo API) | 06, 06c |
| Desktop Início — header fixo | **Criar** — header desktop com data, título configurável, busca, Bell | D1 |
| Desktop Início — hero card | **Criar** — card "SUA PRÓXIMA PARTIDA" (compartilhado com 04b) | 04b, D1 |
| Desktop Início — grid de salas | **Refatorar** `inicio/page.tsx` — `lg:grid-cols-2` para feed desktop | D1 |
| Desktop Gestão — 2 colunas | **Refatorar** `GestaoClient` — layout duas colunas no `lg:`, coluna direita incorpora Ajustes | D2 |
| Feature icons — border-radius | **Corrigir** — `rounded-[var(--radius-md)]` → `rounded-full` nos containers de ícone auth | D3, D4 |
| `rounded-lg` / `rounded-xl` / `rounded-2xl` sem token | **Normalizar** — substituir por `rounded-[var(--radius-*)]` em todos os componentes | global |

---

## Ordem de correção proposta

### Fase A — Sala (todas as variantes) — prioritário

1. **Refatorar `page.tsx` header** — `←` + "Sala" (estático) + share icon. Mover room.title + Badge para secção abaixo.  
2. **Expandir linhas de detalhe** — 4 linhas com ícones corretos (calendar, MapPin, Users × 2).  
3. **Progress bar única** — esconder barra de goleiros.  
4. **Trocar Radix Tabs → `<SegmentedControl>`** com labels "Linha · N / Goleiros · x/y / Espera · N".  
5. **Player rows — subtítulo** — posição traduzida ou fallback vazio (sem "—"); invitedBy aguarda backend.  
6. **Footer fixo por papel** — 3 variantes (visitante / confirmado / org+co-org).  
7. **Refatorar `EntrarPageClient`** — heading, coluna única, `<RoleCard description>`, info box, footer fixo, lógica de vagas lotadas.  
8. **Adicionar `description` prop ao `<RoleCard>`**.

### Fase B — Telas ALTA (em ordem de impacto)

9. **03 Pedido enviado** — ícone Hourglass, Badge, card sala, 2 botões de ação, back navigation.  
10. **04b Início** — saudação personalizada (data + nome) + hero card "SUA PRÓXIMA PARTIDA".  
11. **02b Completar perfil** — layout tela cheia + back navigation + `<PositionChipSelector>`.  
12. **06 Gestão** — SegmentedControl, labels corretos, stats cards, cabeçalho de seção, unificar /ajustes como aba.  
13. **D1 Início desktop** — header fixo + hero card + grid 2 colunas.  
14. **D2 Gestão desktop** — layout 2 colunas + painel ajustes inline + botões header.

### Fase C — MÉDIA e BAIXA

15. Seção "Salas abertas" + label + link "Ver todas" no Início (04b).  
16. ApprovalCard — `<RoleChip>` no chip de função.  
17. Toggle "Travar sala" em Ajustes (06b).  
18. Info box em Ajustes + botões "Salvar" globais.  
19. Convite (08) — verificação Figma + header + estados de erro.  
20. D3/D4 feature icons: `rounded-full`.  
21. Landing — badge wording + âncora "Para quem organiza".  
22. `rounded-lg/xl/2xl` → tokens em todos os componentes.  
23. Telas 09–14 + 07 + 07b — aguardam verificação Figma (ver pendências abaixo).

---

## Pendências (Figma rate limit)

As seguintes telas NÃO foram auditadas visualmente — verificação Figma necessária:

| Nó | Código | Candidato de rota |
|----|--------|-------------------|
| 13:260 | 07 Sorteio | /salas/[id]/sorteio |
| 32:432 | 07b Sorteio variante | /salas/[id]/sorteio |
| 7:315 | 08 Convidar | /convite/[token] |
| 39:462 | 09 | ? |
| 39:586 | 09b | ? |
| 39:702 | 09c | ? |
| 33:396 | 10 | ? |
| 33:450 | 11 | ? |
| 33:536 | 12 | ? |
| 33:604 | 13 | ? |
| 33:716 | 14 | ? |

Rotas ainda não mapeadas (candidatos): `/partidas`, `/salas/criar`, `/salas/[id]/pesos`, `/salas/[id]/partida`, `/salas/[id]/resumo`, `/perfil/editar`.

---

## Perguntas

1. **`invitedBy`**: o subtítulo "Convidado de Carlos" requer um campo que rastreie quem convidou o membro. Isso deve ser adicionado ao backend e ao `RoomMemberSummary`? Ou preferir omitir o subtítulo nesses casos?

2. **Gestão unificada**: a maior divergência estrutural é que o Figma coloca Ajustes como 3ª aba dentro de Gestão, mas a implementação usa rotas separadas. Confirmar que devemos reestruturar para aba única (/gestao com 3 tabs)?

3. **`invitedBy` + ApprovalCard origem**: o card de aprovação mostra "Indicado por Carlos · há 12 min" e "Pediu no WhatsApp · há 1h". Esses campos de origem existem ou precisam ser criados no backend?

4. **Sorteio, Convite, e telas 09–14**: a auditoria visual ficou pendente. Posso re-executar após o reset do limite Figma (ocorreu às 20:10 BRT) e entregar um adendo, ou prefere iniciar as correções com o que temos?
