# Audit Group 3 — Gestão + Ajustes (06, 06b, 06c, 06d, 06e)

## 06 — Gestão (aba Solicitações)
**Rota:** /salas/[id]/gestao
**Nó Figma:** 7:124

### Divergências
| # | Área | Divergência | Severidade | Arquivo:Linha |
|---|------|-------------|------------|---------------|
| 1 | Tabs — estilo | Figma usa SegmentedControl (pill/capsule, fundo escuro, active = pill accent). Implementação usa Radix Tabs com underline (`border-b-2 border-accent-default`). Componente SegmentedControl já existe em `web/components/ui/SegmentedControl.tsx`. | ALTA | GestaoClient.tsx:127-151 |
| 2 | Tabs — labels | Figma: "Solicitações · N", "Jogadores", "Ajustes". Implementação: "Aguardando", "Confirmados", "Espera". A aba "Ajustes" está dentro da tela de Gestão no Figma, não é rota separada. | ALTA | GestaoClient.tsx:132-136 |
| 3 | Stats row | Figma mostra 3 cartões de estatísticas no topo da lista (Na linha 11/16, Goleiros 1/2, Pedidos **2** em destaque accent). Implementação não tem essa seção — stats aparecem apenas na barra inferior. | ALTA | GestaoClient.tsx:102-203 |
| 4 | Cabeçalho de seção | Figma mostra "Aguardando aprovação" à esquerda + "4 vagas livres" à direita antes dos cards. Implementação não tem esse cabeçalho. | ALTA | GestaoClient.tsx:153-169 |
| 5 | ApprovalCard — subtítulo | Figma mostra origem + tempo ("Indicado por Carlos · há 12 min" / "Pediu no WhatsApp · há 1 h"). Implementação mostra posição preferida + função de jogo, sem origem nem tempo. | ALTA | ApprovalCard.tsx:96-110 |
| 6 | ApprovalCard — chip de função | Figma usa ícone de pessoas + label ("🧍 Linha", "🥅 Goleiro") com pill colorida. Implementação exibe texto simples ("Função: Linha"). O componente RoleChip já existe mas não é usado aqui. | MÉDIA | ApprovalCard.tsx:100-110 |
| 7 | Estrutura navegacional | No Figma, "Ajustes" é uma das 3 abas dentro da tela Gestão (/gestao). Na implementação, Ajustes é uma rota separada (/ajustes) e a aba 3 do Gestão não existe. | ALTA | GestaoClient.tsx (estrutura) |

---

## 06b — Ajustes (aba dentro de Gestão)
**Rota:** /salas/[id]/ajustes → no Figma é aba "Ajustes" dentro de /salas/[id]/gestao
**Nó Figma:** 13:178

### Divergências
| # | Área | Divergência | Severidade | Arquivo:Linha |
|---|------|-------------|------------|---------------|
| 1 | Header/rota | Figma mostra "Gestão da sala" + room.title (tab "Ajustes" ativa). Implementação usa header "Ajustes da sala" em rota separada. | ALTA | AjustesClient.tsx:178 |
| 2 | Label "Linha por time" | Figma: "Linha por time". Implementação: "Jogadores por time". | BAIXA | AjustesClient.tsx:193-198 |
| 3 | Info box em Formato | Figma mostra info box "16 na linha com 4 por time formam 4 times. Sobras ficam de reserva." logo abaixo dos steppers, antes das Regras. Implementação não tem essa info box. | MÉDIA | AjustesClient.tsx:182-215 |
| 4 | Toggle "Travar sala" | Figma mostra toggle "Travar sala · Bloqueia novas entradas e libera o sorteio." Implementação não tem esse toggle (o lock é feito via "Iniciar sala"). | ALTA | AjustesClient.tsx:219-245 |
| 5 | Botões "Salvar" por seção | Figma não mostra botões "Salvar" individuais por seção. O save parece ser global ou automático. Implementação tem "Salvar formato" + "Salvar" (regras) como botões separados. | MÉDIA | AjustesClient.tsx:206-214, 237-244 |
| 6 | Seções extras não mostradas no Figma | AjustesClient tem seções "STATUS DA SALA", "CO-ORGANIZADORES", "CONVITE". Nenhuma dessas aparece na aba Ajustes do Figma 06b. Podem existir em outros nós ou serem omitidas intencionalmente. | MÉDIA | AjustesClient.tsx:247-376 |

---

## 06c — Gestão com barra de ação visível
**Rota:** /salas/[id]/gestao (estado com vagas disponíveis)
**Nó Figma:** 32:321

### Divergências
| # | Área | Divergência | Severidade | Arquivo:Linha |
|---|------|-------------|------------|---------------|
| 1 | Barra de ação — fundo | Figma usa fundo igual ao restante da tela (bg-bg-app). Implementação usa `bg-bg-sidebar` na barra inferior. | BAIXA | GestaoClient.tsx:208 |
| 2 | (herda divergências de 06) | Mesmas divergências de 06 para tabs, stats, subtítulo e ApprovalCard. | — | — |

---

## 06d — BottomSheet "Iniciar a sala?"
**Rota:** /salas/[id]/gestao (overlay BottomSheet)
**Nó Figma:** 32:399

### Divergências
| # | Área | Divergência | Severidade | Arquivo:Linha |
|---|------|-------------|------------|---------------|
| 1 | Botão "Cancelar" | Figma mostra "Cancelar" como texto simples/link (sem borda, sem background). Implementação usa `Button variant="Ghost" size="Large"` que pode ter padding e height extra. | BAIXA | GestaoClient.tsx:270-277 |
| 2 | Conteúdo | Matches: título, corpo, 3 bullets (Lock/Shuffle/Hand), botão primário. | ✅ | GestaoClient.tsx:233-279 |

---

## 06e — Regras da partida
**Rota:** /salas/[id]/regras
**Nó Figma:** 32:551

### Divergências
| # | Área | Divergência | Severidade | Arquivo:Linha |
|---|------|-------------|------------|---------------|
| 1 | Header — hierarquia | Figma: h1 "Regras da partida" + caption com nome da sala. Implementação usa `text-heading-h3` (menor) para o título. | BAIXA | RegrasClient.tsx:96 |
| 2 | Barra inferior — fundo | Figma: botão no rodapé sem container com bg distinto. Implementação: `bg-bg-sidebar border-t` na action bar. | BAIXA | RegrasClient.tsx:147 |
| 3 | Conteúdo geral | Matches: Duração, Quem Vence (SegmentedControl), Equilíbrio, info box, botão "Salvar regras". | ✅ | RegrasClient.tsx |

---

## Resumo das divergências por severidade (Grupo 3)

| Severidade | Quantidade |
|-----------|-----------|
| ALTA      | 8         |
| MÉDIA     | 6         |
| BAIXA     | 4         |

## Screens identificadas
- 06c (32:321) → /salas/[id]/gestao (estado com barra de ação + action bar visível)
- 06d (32:399) → /salas/[id]/gestao (BottomSheet "Iniciar a sala?")
- 06e (32:551) → /salas/[id]/regras (tela "Regras da partida")

## Observações críticas
1. **A maior divergência estrutural deste grupo:** O Figma coloca "Solicitações", "Jogadores" e "Ajustes" como 3 abas dentro da mesma tela (/gestao). A implementação divide em /gestao (com tabs diferentes) e /ajustes (rota separada). Isso exige reestruturar GestaoClient + mover o conteúdo de AjustesClient para dentro de GestaoClient.
2. **Stats cards:** O trio de cartões (na linha X/Y, goleiros X/Y, pedidos X) no topo da Gestão é um padrão visual importante e está ausente.
3. **ApprovalCard subtítulo:** O campo "Indicado por X · há N min" implica que o backend pode precisar rastrear quem indicou e quando o pedido foi feito. Verificar se `createdAt` existe na entidade Member.
4. **RoleChip component** já existe — deve ser reutilizado dentro do ApprovalCard.
