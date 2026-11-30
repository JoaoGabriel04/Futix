# Comunidades — design

Data: 2026-11-30. Status: aguardando aprovação.

## Intenção e por quê

Hoje qualquer usuário cria uma sala, e uma sala não pertence a nada. Num grupo recorrente (ex.: o fut da igreja, toda terça), outra pessoa pode criar uma sala parecida e ninguém sabe qual é a oficial. Além disso, o histórico do grupo fica espalhado em salas soltas.

A **comunidade** é a dona das salas oficiais de um grupo: quem a comanda é conhecido, as salas criadas nela são reconhecidas como oficiais e as estatísticas do grupo se acumulam num lugar só. Uma sala que não pertence à comunidade, por definição, não é a oficial. Um selo de verificação dado pelo admin do Futix diz qual comunidade é a verdadeira quando houver nomes parecidos.

## Objetivos

- Criar comunidades, públicas ou privadas, comandadas por um Presidente com coordenadores.
- Salas criadas dentro da comunidade, com controle de entrada, sem apagar o modelo atual de sala avulsa.
- Pessoas de fora podem participar de uma sala da comunidade somente por convite individual de um organizador.
- Página da comunidade que serve de endereço fixo para divulgar (em vez de link de cada sala).
- Estatísticas da comunidade (fase 2) e selo de verificação (fase 3).

## Não-objetivos

- Detectar "sala fake" por algoritmo. A prova é visual: pertence ou não à comunidade.
- Chat, feed, posts ou qualquer rede social dentro da comunidade.
- Várias comunidades por sala, ou mover uma sala avulsa já existente para uma comunidade.
- Tela de gestão de admins do Futix (a lista vem de configuração).
- Pagamentos, mensalidade, ranking entre comunidades.

## Anti-objetivos (seria falha mesmo funcionando)

- Atrapalhar quem só quer um racha rápido: sala avulsa continua tão simples quanto hoje.
- Permitir que um desconhecido apareça como organizador "oficial" de uma comunidade alheia.
- Reabrir o problema original: um link de sala aberto que qualquer um use em sala da comunidade.

## Restrições

- Monorepo existente (web Next.js, api Express + Prisma, shared com zod). `exactOptionalPropertyTypes` ligado.
- Reaproveitar o que existe: fluxo de pedido/aprovação, convite individual, tempo real por Socket.IO, trava de linha de sala (`capacity.ts`), padrão de testes do `api`.
- Nunca rodar a suíte inteira do `api` sem excluir `promoteMember.test.ts` (apaga o banco de desenvolvimento).
- Cada fase precisa ser publicável sozinha, sem quebrar o que está em produção.

## Abordagens consideradas

1. **Tabelas novas + estatísticas calculadas na hora (escolhida).** `Community`, `CommunityMember`, `Room.communityId` opcional. Estatísticas por consulta sobre partidas existentes. Simples, sem dado duplicado; pode ficar lenta com muito histórico e então ganha cache.
2. Igual, mais tabela de estatísticas gravada a cada partida. Mais rápida na leitura, mas arrisca números desatualizados ao corrigir partidas. Só se a 1 ficar lenta.
3. Generalizar sala e comunidade num único tipo de grupo. Mexe em tudo que funciona e não traz nada visível. Descartada.

## Decisões do usuário

- Salas avulsas continuam existindo.
- Comunidade pública ou privada, decidido pelo Presidente.
- O cargo máximo se chama **Presidente**; ele elege **coordenadores**.
- Entrada na comunidade: pública entra direto; privada pede e é aprovada por Presidente ou coordenador.
- Só Presidente e coordenadores criam salas na comunidade.
- Cada sala da comunidade escolhe: "só membros da comunidade" (entra direto) ou "aprovar cada pedido".
- Pessoas de fora entram numa sala da comunidade **somente por convite individual** (uso único, 24 h) gerado por um organizador da sala. Entram só naquela sala e não viram membros.
- Selo de verificação dado pelo admin do Futix, com design próprio do Futix.
- Admin definido por lista de e-mails em variável de ambiente; verifica pela página da comunidade, em botão que só ele vê.

## Modelo (esboço, o construtor refina)

- `Community`: id, nome, `slug` único (endereço fixo `/comunidades/<slug>`), descrição, visibilidade (`PUBLIC` | `PRIVATE`), `verified` (bool, padrão falso), `verifiedAt`, criada em, arquivada em.
- `CommunityMember`: comunidade, usuário, cargo (`PRESIDENT` | `COORDINATOR` | `MEMBER`), status (`PENDING` | `ACTIVE` | `REJECTED` | `LEFT` | `REMOVED`), datas. Um único `PRESIDENT` ativo por comunidade.
- `Room`: `communityId` opcional; nova regra de entrada para salas de comunidade (`MEMBERS_ONLY` | `APPROVAL`).
- Admin do Futix: sem tabela nova; `ADMIN_EMAILS` na configuração do `api`.

## Regras principais

- Criar sala com `communityId`: só Presidente e coordenadores ativos. O dono da sala é quem a criou e a comunidade segue sendo a dona "oficial".
- Sala `MEMBERS_ONLY`: membro ativo entra direto (vaga ou espera). Quem não é membro ativo não entra pelo link da sala; só pelo convite individual. Sala `APPROVAL`: membro ativo pede e o organizador aprova; de fora só com convite individual, que também cai em aprovação.
- Convite individual de sala de comunidade: gerado por organizador ou co-organizador da sala; a pessoa entra só naquela sala. O que já existe (uso único, 24 h, registra quem convidou) é reaproveitado.
- Comunidade privada: não-membros veem só nome, descrição, selo e botão "Pedir para entrar". Salas e membros só para membros ativos. Pública: qualquer um vê salas abertas e estatísticas; entrar exige apenas clicar.
- Presidente não pode sair sem antes transferir o cargo; transferir é ação explícita. Coordenador não remove outro coordenador nem o Presidente.
- Remover membro da comunidade não cancela salas em que ele já foi confirmado, mas ele sai das salas futuras em `MEMBERS_ONLY` por consistência (a definir pelo construtor com o menor risco).
- Slug: gerado do nome, único, imutável depois de criado (link fixo).
- Selo: só admin altera; removível; sempre visível ao lado do nome da comunidade e nas salas dela.

## Fases

1. **Comunidade (núcleo).** Modelo e API; criar e editar comunidade; público/privado; cargos; pedidos de entrada; página `/comunidades/<slug>` com salas abertas; criar sala dentro da comunidade; regra de entrada da sala; convite individual para quem é de fora; selo "Sala da comunidade <nome>" nas telas de sala.
2. **Estatísticas.** Partidas, gols, artilheiros, presença e ranking da comunidade, calculados por consulta; cache só se medido como lento.
3. **Verificação.** Campo `verified`, `ADMIN_EMAILS`, endpoint e botão do admin, selo visual (design próprio do Futix) na página, na listagem e nas salas.

## Fica para o construtor

- Esquema exato, índices e migrações; nomes de rotas e telas.
- Limites (tamanho do nome, quantidade de comunidades por usuário, quantidade de coordenadores): escolha valores razoáveis e documente.
- Se o design do selo exige novo ícone ou componente.
- Notificações em tempo real para pedidos de entrada na comunidade (seguir o padrão dos pedidos de sala).

## Pontos que decidi sozinho (conferir)

- Nome "Presidente" para o cargo máximo e "Coordenador" para o auxiliar, e "Membro" para os demais.
- Slug imutável, para o endereço divulgado nunca quebrar.
- Comunidade privada mostra só nome/descrição/selo a quem não é membro.
- Admin por variável de ambiente, sem tela de gestão de admins nesta etapa.
- Fase 1 já inclui salas dentro da comunidade (sem isso a comunidade não resolve o problema).
