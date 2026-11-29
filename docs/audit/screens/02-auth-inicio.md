# Audit Group 2 — Auth + Início screens

> Auditado em: 2026-10-24
> Método: Figma get_design_context (nós listados) vs leitura dos arquivos de implementação.
> Nota: screenshots de app ao vivo não foram capturados (sem ferramenta de browser neste fork).

---

## 01 — Entrar
**Rota:** /entrar
**Nó Figma:** 5:29
**Ficheiro principal:** web/app/(auth)/entrar/EntrarClient.tsx

### Divergências
| # | Área | Divergência | Severidade | Arquivo:Linha |
|---|------|-------------|------------|---------------|
| 1 | Logo mobile | `rounded-2xl` (valor TW hardcoded) em vez de `rounded-[var(--radius-lg)]` | BAIXA | EntrarClient.tsx:143 |
| 2 | Botão "Esqueci minha senha" | Figma mobile não mostra esse botão. Implementação o esconde com `hidden md:flex`, comportamento correto, mas confirmar se o Desktop node (D3) o inclui | BAIXA | EntrarClient.tsx:211 |

### Observação
Estrutura geral (logo → título → subtítulo → inputs → CTA → divider → social → link cadastro) está fiel ao Figma. Ícones G/D nos social buttons estão corretamente `md:hidden`. Tipografia e tokens de cor/espaçamento alinhados.

---

## 02a — Criar conta
**Rota:** /cadastro
**Nó Figma:** 39:423 → confirmado como "02a Criar conta"
**Ficheiro principal:** web/app/(auth)/cadastro/CadastroClient.tsx

### Divergências
| # | Área | Divergência | Severidade | Arquivo:Linha |
|---|------|-------------|------------|---------------|
| 1 | Social buttons gap (mobile) | Figma: `gap-[var(--space-sm)]` (8px) entre Google e Discord no mobile. Implementação usa `gap-[var(--space-md)]` (12px) no mobile, `gap-[var(--space-sm)]` apenas no desktop. | MÉDIA | CadastroClient.tsx:294 |
| 2 | Logo mobile | `rounded-xl` (valor TW hardcoded) em vez de `rounded-[var(--radius-md)]` | BAIXA | CadastroClient.tsx:175 |

### Observação
Campos, ordem, subtítulos e estrutura geral correspondem ao Figma. Senha + Confirmar senha ficam `md:flex-row` (desktop), empilhados no mobile — correto.

---

## 02b — Completar perfil
**Rota:** /cadastro/perfil
**Nó Figma:** 11:168
**Ficheiro principal:** web/app/(auth)/cadastro/perfil/page.tsx

### Divergências
| # | Área | Divergência | Severidade | Arquivo:Linha |
|---|------|-------------|------------|---------------|
| 1 | Layout geral | Figma: tela cheia com cabeçalho (← + "Complete seu perfil"). Implementação: card centralizado com `min-h-screen flex items-center justify-center`, sem navegação de topo. | ALTA | page.tsx:128-130 |
| 2 | Navegação de volta | Figma tem ícone ArrowLeft + label "Complete seu perfil" como cabeçalho de página. Implementação não tem back arrow nem header de navegação. | ALTA | page.tsx (ausência) |
| 3 | "Posição preferida" | Figma: seletor de chips pill horizontal (Goleiro / Defensor / Meia / Atacante), h-40px, `rounded-full`. Implementação: Input de texto livre. | ALTA | page.tsx:201-205 |
| 4 | Avatar empty state | Figma: círculo 88px com borda dashed, ícone camera no centro, descrição e botão Ghost "Escolher foto" abaixo. Implementação: componente `<Avatar>` sem ícone camera e com link-texto "Adicionar foto". | MÉDIA | page.tsx:143-170 |
| 5 | Label do CTA | Figma: "Criar conta". Implementação: "Salvar e entrar". | MÉDIA | page.tsx:207 |
| 6 | Texto de rodapé (disclaimer) | Figma mostra: "Sua conta é liberada na hora. A aprovação do organizador só acontece quando você pede vaga em uma sala." posicionado entre os inputs e o CTA. Ausente na implementação. | MÉDIA | page.tsx (ausência) |
| 7 | Label input apelido | Figma: "Apelido nas listas". Implementação: "Apelido". | BAIXA | page.tsx:186 |
| 8 | Label input celular | Figma: "Celular (WhatsApp)". Implementação: "Celular". | BAIXA | page.tsx:191 |

---

## 03 — Pedido enviado
**Rota:** /salas/[id]/pedido
**Nó Figma:** 11:213
**Ficheiro principal:** web/app/(app)/salas/[id]/pedido/PedidoPageClient.tsx

### Divergências
| # | Área | Divergência | Severidade | Arquivo:Linha |
|---|------|-------------|------------|---------------|
| 1 | Cabeçalho de navegação | Figma: ArrowLeft + "Sala" (H3) no topo. Implementação: sem cabeçalho de navegação. | ALTA | PedidoPageClient.tsx (ausência) |
| 2 | Ícone | Figma: ícone hourglass em círculo 96px com `bg-accent-subtle` (verde). Implementação: Clock icon em círculo 80px com `bg-status-warning-subtle` (laranja). | ALTA | PedidoPageClient.tsx:17-19 |
| 3 | Badge de status | Figma: Badge "Pendente" (warning) entre o ícone e o título. Completamente ausente na implementação. | ALTA | PedidoPageClient.tsx (ausência) |
| 4 | Card de info da sala | Figma: card com borda (bg-surface) mostrando título da sala, data/hora, local e "Você entra como" + RoleChip. Completamente ausente na implementação. | ALTA | PedidoPageClient.tsx (ausência) |
| 5 | Botão "Avisar organizador no WhatsApp" | Figma: botão Secondary "Avisar organizador no WhatsApp" (ação primária para contato). Ausente na implementação. | ALTA | PedidoPageClient.tsx (ausência) |
| 6 | Botão "Cancelar pedido" | Figma: botão Ghost "Cancelar pedido". Ausente na implementação. | ALTA | PedidoPageClient.tsx (ausência) |
| 7 | Título | Figma: "Pedido enviado" (sem "!"). Implementação: "Pedido enviado!" | BAIXA | PedidoPageClient.tsx:22 |
| 8 | Texto descritivo | Figma: "O organizador vai avaliar sua entrada nesta sala. Você recebe um aviso assim que for aprovado." Implementação: "Sua solicitação foi enviada ao organizador. Você será notificado quando for aprovado." | MÉDIA | PedidoPageClient.tsx:25 |
| 9 | Layout vertical | Figma: ícone + badge + título + texto + card + spacers + botões — conteúdo centralizado verticalmente com flex-1 spacers. Implementação: items-center sem distribuição flex-1 vertical. | MÉDIA | PedidoPageClient.tsx:15 |

---

## 04b — Início com header
**Rota:** /inicio
**Nó Figma:** 26:252
**Ficheiro principal:** web/app/(app)/inicio/page.tsx

### Divergências
| # | Área | Divergência | Severidade | Arquivo:Linha |
|---|------|-------------|------------|---------------|
| 1 | Saudação personalizada | Figma: data atual (caption-regular, text-muted) + "Fala, [nome]" (22px bold) no topo do content. Implementação: heading "Início" (heading-h2). | ALTA | inicio/page.tsx:44-46 |
| 2 | Card "Próxima partida" | Figma: card de destaque com fundo `bg-accent-default` (verde) mostrando overline "SUA PRÓXIMA PARTIDA", título da sala, data/local e pill "Ver sala". Completamente ausente na implementação. | ALTA | inicio/page.tsx (ausência) |
| 3 | Seção "Salas abertas" | Figma: label "Salas abertas" (17px semibold) + "Ver todas" (13px, text-accent) acima da lista de cards. Ausente na implementação. | MÉDIA | inicio/page.tsx (ausência) |
| 4 | Botão "Criar sala" na heading | Implementação mostra "Criar sala" Primary Small à direita do título "Início". Figma não mostra botão nessa posição. | MÉDIA | inicio/page.tsx:46-52 |
| 5 | MatchCard: label Badge "Lista de espera" | Figma exibe "Lista de espera" (info/azul). Componente Badge usa "Espera" como status label (label diferente). | BAIXA | MatchCard.tsx + Badge.tsx |
| 6 | MatchCard: `rounded-lg` vs token | MatchCard usa `rounded-lg` (TW default ~8px) em vez de `rounded-[var(--radius-lg)]` (16px conforme Figma). Impacta todos os cards. | MÉDIA | MatchCard.tsx:30 |
| 7 | AppHeader | Componente AppHeader implementado (logo 36px, bell, avatar) e renderizado via AppShell para /inicio ✓ | — | AppHeader.tsx:25 |
| 8 | TabBar | Estrutura, altura, padding, estado ativo/inativo e ícones conferidos ✓. Observação técnica: `text-caption-strong` sempre aplicado + `text-caption-regular` aplicado em inativo — dupla aplicação de font-weight (a última classe vence, comportamento correto mas frágil). | BAIXA | TabBar.tsx:73-78 |

---

## Resumo do grupo

| Severidade | Quantidade |
|------------|-----------|
| ALTA       | 10        |
| MÉDIA      | 10        |
| BAIXA      | 7         |
| **Total**  | **27**    |

### Concentração de problemas
- **02b Completar perfil**: 3 ALTA — layout, chip selector ausente, sem back navigation. Requer reescrita quase total da tela.
- **03 Pedido enviado**: 6 ALTA — tela essencialmente incompleta; faltam card da sala, badge, 2 botões de ação, ícone errado.
- **04b Início**: 2 ALTA — faltam a saudação personalizada e o card de destaque da próxima partida.

### Causas raiz comuns
1. **`rounded-lg` em componentes** (MatchCard, potencialmente outros): deveria ser `rounded-[var(--radius-lg)]` (16px). Verificar todos os usos de `rounded-lg`/`rounded-xl`/`rounded-2xl` sem token.
2. **Chip selector de posição**: componente inexistente no projeto. Precisa ser criado (pill chips horizontais com estado selecionado) — usado em 02b e provavelmente em outros fluxos de criação de sala.
3. **Pedido enviado**: tela foi implementada minimalisticamente, sem o conteúdo real do Figma.

### Confirmação 02a
Nó 39:423 é **"02a Criar conta"** (/cadastro).
