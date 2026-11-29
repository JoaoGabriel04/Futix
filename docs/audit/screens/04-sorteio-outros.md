# Audit Group 4 — Sorteio + Convite + outros (07, 07b, 08, 09–14)

> Método: análise de código (sem Figma — rate limit atingido durante execução).
> Itens marcados ⚠️ FIGMA PENDENTE aguardam verificação visual após reset do limite.

---

## 07 — Sorteio (times sorteados)
**Rota:** /salas/[id]/sorteio
**Nó Figma:** 13:260
**Arquivo principal:** web/app/(app)/salas/[id]/sorteio/SorteioClient.tsx

### Divergências
| # | Área | Divergência | Severidade | Arquivo:Linha |
|---|------|-------------|------------|---------------|
| 1 | Cards de time | `rounded-lg` (TW hardcoded ~8px) em vez de `rounded-[var(--radius-md)]` (12px) | BAIXA | SorteioClient.tsx:124 |
| 2 | Action bar — padding | `pt-[12px] pb-[24px]` hardcoded em vez de tokens `--space-md` / `--space-2xl` | BAIXA | SorteioClient.tsx:196 |
| 3 | Action bar — fundo | `bg-bg-sidebar` na barra inferior (padrão recorrente no projeto) — ⚠️ FIGMA PENDENTE: verificar se Figma usa bg-bg-app ou bg-bg-sidebar | BAIXA | SorteioClient.tsx:196 |
| 4 | Layout geral dos times | `grid-cols-2` — ⚠️ FIGMA PENDENTE: verificar se Figma mostra times em colunas ou em cards empilhados | MÉDIA | SorteioClient.tsx:120 |
| 5 | Header | Stacked title + subtitle ("Times sorteados" + sala + "antes da 1ª partida") — ⚠️ FIGMA PENDENTE: verificar header exato | MÉDIA | SorteioClient.tsx:101–106 |
| 6 | Info banner — border-radius | `rounded-md` no banner de info org (12px via token? verificar) | BAIXA | SorteioClient.tsx:111 |

---

## 07b — Sorteio (variante)
**Rota:** /salas/[id]/sorteio
**Nó Figma:** 32:432

⚠️ FIGMA PENDENTE: identificação e comparação visual dependem do reset do Figma rate limit.

Com base no código, 07b provavelmente representa o estado pós-sorteio com barra de ação visível ("Sortear de novo" + "Iniciar partida 1"). Divergências estruturais esperadas são as mesmas de 07.

---

## 08 — Convite / link de sala
**Rota:** /convite/[token]
**Nó Figma:** 7:315
**Arquivo principal:** web/app/(app)/convite/[token]/ConviteClient.tsx

### Divergências
| # | Área | Divergência | Severidade | Arquivo:Linha |
|---|------|-------------|------------|---------------|
| 1 | Header de navegação | Nenhum cabeçalho de navegação (sem back arrow, sem título) | ⚠️ FIGMA PENDENTE | ConviteClient.tsx (ausência) |
| 2 | Info do organizador | Convite não mostra quem enviou / nome do organizador — ⚠️ FIGMA PENDENTE: verificar se Figma exibe avatar + "Convidado por X" | MÉDIA | ConviteClient.tsx |
| 3 | Label do botão | "Entrar na sala" — ⚠️ FIGMA PENDENTE: verificar label exato no Figma | BAIXA | ConviteClient.tsx:106 |
| 4 | Card da sala | Card basic (title, location, date, slots) sem ícones por linha — ⚠️ FIGMA PENDENTE: verificar layout detalhado | MÉDIA | ConviteClient.tsx:82–97 |
| 5 | Estados de erro | Telas de erro (convite inválido, já membro) exibem apenas texto simples sem ícone ou estrutura visual — ⚠️ FIGMA PENDENTE | MÉDIA | ConviteClient.tsx:44–65 |

---

## 09–14 — Telas não auditadas
**Nós Figma:** 39:462 (09), 39:586 (09b), 39:702 (09c), 33:396 (10), 33:450 (11), 33:536 (12), 33:604 (13), 33:716 (14)

⚠️ FIGMA PENDENTE: Rate limit atingido. Não foi possível identificar estas telas nem realizar a auditoria visual.

### Candidatos de implementação (baseado em rotas ainda não mapeadas)
| Rota | Arquivo |
|------|---------|
| /partidas | web/app/(app)/partidas/page.tsx |
| /salas/criar | web/app/(app)/salas/criar/page.tsx |
| /salas/[id]/pesos | web/app/(app)/salas/[id]/pesos/PesosClient.tsx |
| /salas/[id]/partida | web/app/(app)/salas/[id]/partida/PartidaClient.tsx |
| /salas/[id]/resumo | web/app/(app)/salas/[id]/resumo/ResumoClient.tsx |
| /perfil/editar | web/app/(app)/perfil/editar/page.tsx |

### Divergências visíveis no código (independente do Figma)
| # | Tela | Divergência | Severidade | Arquivo:Linha |
|---|------|-------------|------------|---------------|
| 1 | /salas/criar | Papel (LINE/GOALKEEPER) via RoleCards em `grid-cols-2` — mesmo padrão que EntrarPageClient, provável divergência com Figma (ver 05b) | ALTA | criar/page.tsx:210 |
| 2 | /salas/criar | `rounded-md` hardcoded no input de datetime-local (sem usar componente `<Input>`) | BAIXA | criar/page.tsx:142 |
| 3 | /salas/criar | Mobile: botão fixo `bottom-[84px]` hardcoded em vez de token | BAIXA | criar/page.tsx:248 |
| 4 | /partidas | Heading "Partidas" + "Criar sala" no header — ⚠️ FIGMA PENDENTE: verificar se Figma tem esse botão no header ou outro padrão | MÉDIA | partidas/page.tsx:44–53 |
| 5 | /salas/[id]/partida | PartidaClient usa `toast` (Sonner) para erros — verificar se Figma tem um padrão de erro inline em vez de toast | BAIXA | PartidaClient.tsx:1 |

---

## Resumo do grupo (parcial — 09–14 pendentes)
| Severidade | Quantidade |
|-----------|-----------|
| ALTA (confirmada) | 1 |
| MÉDIA | 5+ |
| BAIXA | 4 |
| ⚠️ Pendentes Figma | 8 telas completas + vários itens |
