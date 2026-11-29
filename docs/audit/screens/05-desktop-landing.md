# Audit Group 5 — Desktop views + Landing page

---

## D1 — Início (desktop)
**Rota:** /inicio  
**Nó Figma:** 8:168  
**Rota identificada:** /inicio (desktop layout)

### Divergências
| # | Área | Divergência | Severidade | Arquivo:Linha |
|---|------|-------------|------------|---------------|
| 1 | Header desktop | Nenhum header fixo existe no desktop. `AppHeader` é `lg:hidden`; o título da seção (`Início`) fica dentro do scroll sem data, busca ou notificação | ALTA | components/layout/AppShell.tsx:41, components/layout/AppHeader.tsx:25 |
| 2 | Header — título | Figma mostra "Salas abertas" como título principal do feed; implementação usa "Início" | ALTA | app/(app)/inicio/page.tsx:45 |
| 3 | Header — data | Figma mostra "Terça, 20 de outubro" (data atual) acima do título; ausente na implementação | ALTA | app/(app)/inicio/page.tsx (ausente) |
| 4 | Header — busca | Figma tem campo de busca "Buscar sala ou jogador" no desktop header; ausente | ALTA | app/(app)/inicio/page.tsx (ausente) |
| 5 | Header — sino | Ícone de notificação (Bell) existe no AppHeader mas é `lg:hidden`; desktop não tem | MÉDIA | components/layout/AppHeader.tsx:42 |
| 6 | Hero card | Figma mostra card "SUA PRÓXIMA PARTIDA" com título, data/local, stats (confirmados / solicitações / vagas livres) e botão "Ver sala"; ausente na implementação | ALTA | app/(app)/inicio/page.tsx (ausente) |
| 7 | Grid de salas | Figma mostra grid 2 colunas × 3 linhas no desktop; implementação lista cards em coluna única com `max-w-2xl` | ALTA | app/(app)/inicio/page.tsx:72 |
| 8 | Seção "Todas as salas" | Figma tem label "Todas as salas" + link "Ver calendário" acima do grid; ausente | MÉDIA | app/(app)/inicio/page.tsx (ausente) |
| 9 | Botão "Criar sala" | Botão aparece no header da página, redundante com "Nova sala" no Sidebar | BAIXA | app/(app)/inicio/page.tsx:46-52 |
| 10 | Layout máx-largura | Conteúdo principal usa `max-w-2xl mx-auto`; Figma usa largura total disponível na área direita do Sidebar | ALTA | app/(app)/inicio/page.tsx:42 |

---

## D2 — Gestão (desktop)
**Rota:** /salas/[id]/gestao  
**Nó Figma:** 8:404  
**Rota identificada:** /salas/[id]/gestao (desktop layout)

### Divergências
| # | Área | Divergência | Severidade | Arquivo:Linha |
|---|------|-------------|------------|---------------|
| 1 | Layout geral | Figma mostra layout duas colunas no desktop: coluna esquerda (aprovações + membros) e coluna direita (Formato da partida, Regras da sala, Co-organizadores). Implementação usa coluna única com tabs | ALTA | app/(app)/salas/[id]/gestao/GestaoClient.tsx:102-106 |
| 2 | Painel direito ausente | "Formato da partida" (steppers de vagas/linha/goleiro), "Regras da sala" (toggles) e "Co-organizadores" ficam em /ajustes; não aparecem na tela de Gestão desktop conforme Figma | ALTA | app/(app)/salas/[id]/gestao/GestaoClient.tsx (ausente) |
| 3 | Título do header | Implementação: "Gestão da Sala" (h1) + room.title como subtítulo. Figma: "Gestão · Racha de Sábado" com breadcrumb de data/hora/local inline | MÉDIA | app/(app)/salas/[id]/gestao/GestaoClient.tsx:117-123 |
| 4 | Botões top-right | Figma mostra "Travar sala" (Secondary) + "Sortear times" (Primary) no canto superior direito do header desktop. Implementação tem "Iniciar sala" via BottomSheet no action bar inferior, sem "Travar sala" | ALTA | app/(app)/salas/[id]/gestao/GestaoClient.tsx (action bar, linha ~200+) |
| 5 | Approval cards layout | Figma desktop mostra 2 ApprovalCards lado a lado (2 por linha). Implementação lista em coluna única | MÉDIA | app/(app)/salas/[id]/gestao/GestaoClient.tsx:154-170 |
| 6 | Tabs vs. seções contínuas | Figma não usa tabs: "Aguardando aprovação" + "Confirmados" aparecem como seções contínuas visíveis simultaneamente. Implementação usa Radix Tabs (só uma seção visível por vez) | ALTA | app/(app)/salas/[id]/gestao/GestaoClient.tsx:126-151 |
| 7 | Subtítulo dos confirmados | Figma: "Confirmados · linha 11/16 · goleiros 1/2" como heading da seção. Implementação usa tab label genérico "Confirmados" | BAIXA | GestaoClient.tsx:134 |

---

## D3 — Entrar (desktop)
**Rota:** /entrar  
**Nó Figma:** 37:888

### Divergências
| # | Área | Divergência | Severidade | Arquivo:Linha |
|---|------|-------------|------------|---------------|
| 1 | Feature icons — formato | Figma mostra containers dos ícones como círculos (border-radius 50%). Implementação usa `rounded-[var(--radius-md)]` que resulta em quadrado com bordas arredondadas (≈8px) | MÉDIA | app/(auth)/entrar/EntrarClient.tsx:114 |
| 2 | Proporção painel esquerdo | Implementação fixa `w-[720px]` (exatamente 50% de 1440px). Figma parece mostrar painel esquerdo ligeiramente menor (~45%). Necessita verificação em 1440px | BAIXA | app/(auth)/entrar/EntrarClient.tsx:63 |

### Conformidades notáveis
- Headline "Seu racha, organizado." com "organizado." em accent-default ✅
- 3 feature rows com ícone + label ✅
- Formulário: campos E-mail, Senha, "Esqueci minha senha", botão Entrar, divider, botões sociais, link "Criar conta" ✅
- "Bem-vindo de volta. Entre para ver suas salas." subtitle ✅

---

## D4 — Criar conta (desktop)
**Rota:** /cadastro  
**Nó Figma:** 40:860

### Divergências
| # | Área | Divergência | Severidade | Arquivo:Linha |
|---|------|-------------|------------|---------------|
| 1 | Feature icons — formato | Mesma divergência de D3: quadrado arredondado vs círculo no Figma | MÉDIA | app/(auth)/cadastro/CadastroClient.tsx:147 |
| 2 | Termos de uso | Figma: "termos de uso" aparece como texto com link (accent). Implementação: texto puro, sem âncora | BAIXA | app/(auth)/cadastro/CadastroClient.tsx:271-273 |

### Conformidades notáveis
- Layout duas colunas (branding esquerda + form direita) ✅
- Nome / E-mail em colunas únicas; Senha / Confirmar lado a lado no desktop ✅
- Botões Google | Discord lado a lado no desktop ✅
- "Já tem conta? Entrar" link ✅

---

## D5 — Perfil (desktop)
**Rota:** /perfil  
**Nó Figma:** 40:950

### Divergências
| # | Área | Divergência | Severidade | Arquivo:Linha |
|---|------|-------------|------------|---------------|
| 1 | "Remover foto" visibilidade | Figma mostra o botão "Remover foto" sempre visível no card de avatar. Implementação renderiza condicionalmente: `{user?.avatarUrl && (...)}` | BAIXA | app/(app)/perfil/PerfilClient.tsx:372 |
| 2 | Largura coluna esquerda | Implementação: `w-[360px]`. Figma parece ligeiramente mais largo (~380-400px). Necessita verificação em 1440px | BAIXA | app/(app)/perfil/PerfilClient.tsx:323 |

### Conformidades notáveis
- Layout duas colunas (avatar card esquerda + form + contas conectadas direita) ✅
- Avatar 128px com overlay de câmera (tamanho e posição) ✅
- Nome, @handle, chips de posição ✅
- Dados pessoais: Nome/Apelido + Celular/E-mail em pares lado a lado ✅
- Position chips selecionáveis ✅
- Cancelar + Salvar alterações ✅
- Contas conectadas: Google/Discord/E-mail e senha com chip "Conectado" ou link "Conectar" ✅
- "Sair da conta" botão Danger full-width ✅

---

## L1 — Landing (desktop)
**Rota:** /  
**Nó Figma:** 37:3

### Divergências
| # | Área | Divergência | Severidade | Arquivo:Linha |
|---|------|-------------|------------|---------------|
| 1 | Nav — âncora "Para quem organiza" | Link aponta para `#como-funciona` (mesmo destino de "Como funciona"). Figma implica seção dedicada; implementação não tem seção `#para-quem-organiza` separada | BAIXA | components/landing/LandingNav.tsx:18 |
| 2 | Badge hero — texto | Figma: "Grátis. Feito para o Futbol da Comunidade." Implementação: "Grátis, feito para o futebol da comunidade" (vírgula vs ponto; casing diferente) | BAIXA | components/landing/LandingHero.tsx:64-66 |

### Conformidades notáveis
- Nav completo com links de seção + "Entrar" + "Criar conta" ✅
- Hero: badge, headline "Seu racha, organizado.", description, "Criar conta grátis" + "Já tenho conta", PhoneMock ✅
- Trust badges: "Sem pagamento", "Times equilibrados", "Placar ao vivo" ✅
- Seções: Como funciona (4 steps em grid horizontal desktop), Recursos, CTA, Footer ✅
- Decorative glow circles ✅

---

## L2 — Landing (mobile)
**Rota:** /  
**Nó Figma:** 37:202

### Divergências
| # | Área | Divergência | Severidade | Arquivo:Linha |
|---|------|-------------|------------|---------------|
| 1 | Badge hero — texto | Mesma divergência de L1 (vírgula vs ponto, casing) | BAIXA | components/landing/LandingHero.tsx:64-66 |
| 2 | PhoneMock posição mobile | Figma mostra o mock de telefone acima das seções de steps (scrollando). Implementação renderiza o PhoneMock dentro da seção Hero (`mt-6 h-[600px]`); pode ficar muito alto em viewports < 390px | BAIXA | components/landing/LandingHero.tsx:109 |

### Conformidades notáveis
- Nav mobile: apenas logo + "Entrar" (sem links de seção, sem "Criar conta" button) ✅
- Hero: conteúdo idêntico ao desktop, layout em coluna ✅
- Steps: coluna única no mobile ✅
- CTA buttons empilhados verticalmente ✅

---

## Identificação dos nós desconhecidos
| Código | Nó Figma | Rota identificada |
|--------|---------|-------------------|
| D1 | 8:168 | /inicio (desktop — "Salas abertas" feed) |
| D2 | 8:404 | /salas/[id]/gestao (desktop — Gestão combinada com painel de ajustes) |

---

## Resumo por severidade

| Severidade | Total | Telas afetadas |
|-----------|-------|----------------|
| ALTA | 8 | D1 (5), D2 (4) |
| MÉDIA | 5 | D1 (2), D2 (2), D3 (1), D4 (1) |
| BAIXA | 9 | D1 (1), D5 (2), D3 (1), D4 (1), L1 (2), L2 (2) |

**Total de divergências: 22**

---

## Componentes compartilhados a criar ou corrigir

1. **Desktop Início header** (novo componente): header fixo para desktop com data atual, título configurável, campo de busca e ícone Bell. Deve substituir a ausência de AppHeader em `lg:` breakpoint. Impacta: D1.

2. **HeroNextMatch** (novo componente): card "SUA PRÓXIMA PARTIDA" mostrando a próxima sala confirmada do usuário com stats (confirmados, solicitações, vagas livres) e botão "Ver sala". Impacta: D1.

3. **MatchCard grid** (refatoração de InicioPage): trocar `flex-col` por `grid grid-cols-1 lg:grid-cols-2` para o feed de salas no desktop. Impacta: D1.

4. **GestaoClient — layout desktop duas colunas**: envolver conteúdo atual em coluna esquerda e criar coluna direita que incorpora os painéis de Ajustes (Formato da partida, Regras da sala, Co-organizadores) para `lg:`. Impacta: D2.

5. **Feature icon containers** (D3 e D4): trocar `rounded-[var(--radius-md)]` por `rounded-full` nos containers de ícone do painel de branding das telas de auth. Impacta: D3, D4.

---

## Ordem de correção proposta

1. **D2** — Gestão desktop duas colunas (ALTA, architectural)
2. **D1** — Início desktop: header + hero card + grid (ALTA, múltiplos pontos)
3. **D3/D4** — Feature icons (MÉDIA, compartilhado, 1 linha de código)
4. **L1/L2** — Badge wording + âncora "Para quem organiza" (BAIXA, trivial)
5. **D4** — Termos hyperlink (BAIXA)
6. **D5** — Largura coluna + "Remover foto" (BAIXA)
