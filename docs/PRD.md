# PRD — Catraca (MVP de Venda de Ingressos)

## 1. Visão Geral

A **Catraca** é uma plataforma para venda e operação de ingressos de eventos pequenos (shows em bar, workshops, meetups). O produto atende quatro perfis:

- **Visitante:** acessa a vitrine pública de eventos sem login.
- **Participante:** cria conta (nome, e-mail, senha), entra, sai, compra ingressos na vitrine e acompanha seus ingressos em "Meus ingressos".
- **Organizador:** contas provisionadas exclusivamente via seed; cria, edita, publica, cancela, faz check-in e acompanha o painel dos próprios eventos.
- **Parceiro:** sistema externo autenticado via cabeçalho `X-Api-Key` que consulta eventos, efetua compras e consulta ingressos pela API de parceiros de contrato fixo.

### Modelo de Status de Ingresso

| Rótulo na UI | Valor na API | Quando se aplica |
| --- | --- | --- |
| `pendente` | `pending` | Compra criada, aguardando resposta do gateway |
| `confirmado` | `confirmed` | Gateway aprovou o pagamento |
| `recusado` | `declined` | Gateway recusou o pagamento |
| `cancelado` | `cancelled` | Estava `pending` quando o evento foi cancelado |
| `estornado` | `refunded` | Estava `confirmed` quando o evento foi cancelado |

O check-in (`checkedIn: boolean`) é um atributo independente do status do ingresso.

### Gateway de Pagamento Simulado (Modo Padrão)

Todo pagamento passa por um gateway assíncrono simulado (sem credenciais externas). O cartão deve conter exatamente **16 dígitos numéricos** (rejeitado antes de criar ingresso se inválido):

- Final `0001`: aprovado (`confirmed`), atraso entre 2 e 5 segundos
- Final `0002`: recusado (`declined`), atraso entre 2 e 5 segundos
- Final `0003`: aprovado (`confirmed`), atraso entre 30 e 40 segundos
- Final `0004`: recusado (`declined`), atraso entre 30 e 40 segundos
- Qualquer outro final (16 dígitos): recusado (`declined`), atraso entre 2 e 5 segundos

---

## 2. Catálogo de Features (`Provides` / `Consumes`)

### F01 — Plataforma, Banco de Dados, Auth e Controle de Acesso (`F01-auth-access`)
- **Wave:** 1
- **Consumes:** Nenhuma (fundação do sistema)
- **Provides:**
  - Pool PostgreSQL, executor de migrations SQL idempotentes (`schema_migrations`) e seed idempotente (Organizador A, Organizador B, Participante seed)
  - Autenticação baseada em sessão HTTP-only cookie: cadastro de participante (nome, e-mail, senha), login e logout para participante e organizador
  - Middlewares de controle de acesso: `requireParticipant`, `requireOrganizer`, `requireEventOwner` (R13) e `requirePartnerApiKey` (`401 {"error":"unauthorized"}`)
  - Layout HTML base, navegação por perfil, utilitários de formatação BRL (`R$ X,XX`) e endpoint `/health`
- **Critérios de Aceite:**
  - `AC-F01-01`: O ambiente sobe com `./scripts/up.sh` a partir de clone limpo com migrations e seed aplicadas, e rodar a seed novamente (ou derrubar e subir de novo) não gera erro nem duplica usuários.
  - `AC-F01-02`: Participante consegue criar conta nova (nome, e-mail, senha), entrar e sair pela interface; organizador não possui fluxo de cadastro na UI e entra com credenciais da seed.
  - `AC-F01-03` (**R13**): Visitante e participante não acessam rotas `/organizer/*` (nenhum dado de organizador é exposto).
  - `AC-F01-04` (**R13**): `requireEventOwner` bloqueia acesso de um organizador a eventos pertencentes a outro organizador sem vazar nenhum dado do evento.
  - `AC-F01-05`: `requirePartnerApiKey` rejeita requisições sem cabeçalho `X-Api-Key` ou com chave inválida retornando HTTP `401` com `{"error":"unauthorized"}`.

### F02 — Gestão de Eventos e Vitrine Pública (`F02-events-catalog`)
- **Wave:** 2
- **Consumes:** `F01` (pool PostgreSQL, sessão, `requireOrganizer`, `requireEventOwner`, layout base)
- **Provides:**
  - CRUD de eventos para organizador: criar rascunho, listar próprios eventos, editar, publicar
  - Validações de domínio do evento: campos obrigatórios, lotação inteira `>= 1`, preço `> 0`, data de início obrigatoriamente no futuro ao criar e editar (R01)
  - Ciclo de vida `draft -> published` e proteção de visibilidade (R02)
  - Página de gestão com URL dedicada `/organizer/events/:id` (R04)
  - `EventService`: consultas de eventos publicados, cálculo de `occupiedSeats` e `availableSeats` (R05), atualização de lotação com validação `>= occupiedSeats` e alteração de preço apenas para compras futuras (R03)
  - Vitrine pública (`/`) listando apenas eventos publicados e não cancelados (R02)
- **Critérios de Aceite:**
  - `AC-F02-01` (**R01**): Criação e edição exigem nome, data/hora de início no futuro, local, lotação inteira `>= 1` e preço em reais `> 0`; datas no passado ou valores inválidos são rejeitados com mensagem clara.
  - `AC-F02-02` (**R02**): Todo evento nasce como `draft`, permanece fora da vitrine pública enquanto rascunho e passa a aparecer na vitrine após publicação.
  - `AC-F02-03` (**R03**, **R05**): A edição permite aumentar a lotação, rejeita redução abaixo das vagas ocupadas (`pending + confirmed`) e aceita alteração de preço sem modificar ingressos já existentes.
  - `AC-F02-04` (**R04**, **R13**): Cada evento possui URL própria de gestão (`/organizer/events/:id`), acessível exclusivamente pelo organizador dono do evento; a lista em `/organizer/events` exibe apenas os eventos do organizador autenticado.

### F03 — Motor de Compras, Concorrência e Gateway Simulado (`F03-purchases-gateway`)
- **Wave:** 3
- **Consumes:**
  - `F01` (pool PostgreSQL, `requireParticipant`, layout base)
  - `F02` (tabela `events`, `EventService`, página de vitrine)
- **Provides:**
  - `PurchaseService.createPurchase`: transação PostgreSQL com lock pessimista `SELECT ... FOR UPDATE` na linha do evento, garantindo que `occupiedSeats <= capacity` mesmo sob alta concorrência (R07)
  - Validação estrita de cartão com 16 dígitos antes da criação do ingresso
  - Snapshot do preço vigente em `tickets.price_paid_cents` no momento da compra (R03)
  - Geração de código único alfanumérico por ingresso (R09)
  - `SimulatedGateway`: processamento assíncrono não bloqueante respeitando os finais `0001`–`0004` e demais finais, atualizando status com guarda condicional `WHERE id = $1 AND status = 'pending'` (R06, R08)
  - Fluxo de compra na vitrine para participante logado, exibição de `Ingressos esgotados` quando sem vaga (R07) e página "Meus ingressos" (`/my-tickets`) mostrando evento, rótulo de status e código (R09)
- **Critérios de Aceite:**
  - `AC-F03-01` (**R05**, **R06**): Cada compra cria 1 ingresso no status `pending`, ocupa 1 vaga imediatamente e responde sem aguardar o gateway; cartão fora de 16 dígitos numéricos é rejeitado antes de criar ingresso.
  - `AC-F03-02` (**R07**): Sem vagas disponíveis, a vitrine exibe `Ingressos esgotados` e tentativas de compra são recusadas com erro `sold_out`; sob 30 compras simultâneas em evento de lotação 5, exatamente 5 ingressos são criados e 25 falham com `sold_out`.
  - `AC-F03-03` (**R05**, **R08**): Cartão final `0001` confirma em 2–5s; `0002` e outros finais recusam em 2–5s liberando a vaga; `0003` confirma em 30–40s; `0004` recusa em 30–40s liberando a vaga (atrasos configuráveis apenas no harness de testes).
  - `AC-F03-04` (**R09**): Cada ingresso recebe código único; em "Meus ingressos" o participante visualiza nome do evento, status traduzido (`pendente`, `confirmado`, `recusado`, `cancelado`, `estornado`) e código do ingresso.

### F04 — API de Parceiros (`F04-partner-api`)
- **Wave:** 4 *(Paralela com F05)*
- **Consumes:**
  - `F01` (`requirePartnerApiKey`)
  - `F02` (listagem de eventos publicados e `availableSeats`)
  - `F03` (`PurchaseService.createPurchase`, consulta de ingressos de qualquer canal)
- **Provides:**
  - `GET /api/partner/events` — retorna eventos publicados e não cancelados com `id`, `name`, `startsAt`, `priceCents`, `availableSeats`
  - `POST /api/partner/events/:eventId/purchases` — ordem estrita de validação: `401 unauthorized` -> `422 invalid_request` -> `404 event_not_available` -> `409 sold_out` -> `202 { ticketId, code, status: "pending" }`
  - `GET /api/partner/tickets/:ticketId` — consulta ingresso de qualquer canal (`200 { ticketId, code, eventId, status, checkedIn }` ou `404 {"error":"ticket_not_found"}`)
- **Critérios de Aceite:**
  - `AC-F04-01` (**R02**, **R05**): `GET /api/partner/events` retorna `200` com somente eventos publicados e não cancelados contendo `id`, `name`, `startsAt`, `priceCents` e `availableSeats` conforme R05.
  - `AC-F04-02` (**R06**, **R07**, **R08**): `POST /api/partner/events/:eventId/purchases` aplica a ordem exata `401 -> 422 -> 404 -> 409 -> 202`, retorna `pending` imediatamente e obedece ao gateway simulado e à garantia de concorrência (30 simultâneas para lotação 5 = 5x `202` e 25x `409`).
  - `AC-F04-03` (**R09**): `GET /api/partner/tickets/:ticketId` retorna `200` com `ticketId`, `code`, `eventId`, `status`, `checkedIn` para compras feitas tanto pela API quanto pela vitrine, e `404 {"error":"ticket_not_found"}` quando inexistente.

### F05 — Check-in e Painel do Evento (`F05-checkin-dashboard`)
- **Wave:** 4 *(Paralela com F04)*
- **Consumes:**
  - `F01` (`requireEventOwner`, formatação BRL)
  - `F02` (página de gestão `/organizer/events/:id`, dados e status do evento)
  - `F03` (tabela `tickets`, códigos únicos, status, `price_paid_cents`)
- **Provides:**
  - Operação de check-in em `/organizer/events/:id` seguindo rigorosamente a precedência de R10 e gravando `checked_in = true`
  - Painel de métricas do evento em `/organizer/events/:id` consolidando vendas da vitrine e da API de parceiros (R12)
- **Critérios de Aceite:**
  - `AC-F05-01` (**R10**): O check-in avalia exatamente nesta ordem e exibe as mensagens literais:
    1. Código inexistente ou de outro evento: `Ingresso inválido para este evento`
    2. Evento cancelado: `Evento cancelado`
    3. Ingresso não confirmado: `Ingresso não confirmado`
    4. Ingresso já utilizado: `Ingresso já utilizado`
    5. Caso contrário (marca `checked_in = true`): `Entrada liberada`
  - `AC-F05-02` (**R03**, **R05**, **R12**): O painel do evento exibe exatamente: `Confirmados` (inclui com check-in), `Pendentes`, `Check-ins` (confirmados com `checked_in = true`), `Vagas disponíveis` (R05), `Receita` (soma de `price_paid_cents` dos confirmados) e `Estornados` (`refunded`).

### F06 — Cancelamento Irreversível de Evento e Estorno (`F06-event-cancellation`)
- **Wave:** 5
- **Consumes:**
  - `F02` (ciclo de vida do evento, bloqueio de edição/publicação e vitrine)
  - `F03` (ingressos `pending`/`confirmed`, guarda de transição do gateway)
  - `F04` (remoção da listagem e `404 event_not_available` nas compras da API de parceiros)
  - `F05` (mensagem `Evento cancelado` no check-in e métricas zeradas + `Estornados` no painel)
- **Provides:**
  - Ação de cancelamento irreversível para eventos publicados em `/organizer/events/:id`
  - Transação atômica (`SELECT ... FOR UPDATE`) que marca evento como `cancelled`, converte `confirmed -> refunded` e `pending -> cancelled` em menos de 10 segundos e impede qualquer edição, republicação ou venda futura
  - Blindagem contra respostas tardias do gateway simulado (cartões `0003`/`0004` após cancelamento)
- **Critérios de Aceite:**
  - `AC-F06-01` (**R11**): Organizador dono pode cancelar evento `published`; o cancelamento é irreversível, remove o evento da vitrine e impede edição e republicação tanto na UI quanto nas rotas POST.
  - `AC-F06-02` (**R08**, **R11**): Em até 10 segundos após o cancelamento, ingressos `confirmed` viram `refunded` e ingressos `pending` viram `cancelled`; respostas do gateway que chegam depois (ex.: cartão `0003` após 45s) não alteram nenhum status.
  - `AC-F06-03` (**R05**, **R10**, **R11**, **R12**): Evento cancelado apresenta `Vagas disponíveis = 0`, `Confirmados = 0`, `Pendentes = 0`, `Check-ins = 0`, `Receita = R$ 0,00`, `Estornados` igual aos ingressos que estavam confirmados, e check-in responde `Evento cancelado`.

---

## 3. Grafo de Dependências e Waves

```mermaid
graph TD
  F01["F01: Auth & Acesso (Wave 1)"]
  F02["F02: Eventos & Vitrine (Wave 2)"]
  F03["F03: Compras & Gateway (Wave 3)"]
  F04["F04: API de Parceiros (Wave 4 - Paralela)"]
  F05["F05: Check-in & Painel (Wave 4 - Paralela)"]
  F06["F06: Cancelamento & Estorno (Wave 5)"]

  F01 --> F02
  F01 --> F03
  F02 --> F03
  F01 --> F04
  F02 --> F04
  F03 --> F04
  F01 --> F05
  F02 --> F05
  F03 --> F05
  F02 --> F06
  F03 --> F06
  F04 --> F06
  F05 --> F06
```

### Plano de Waves

| Wave | Modo | Features | Integração |
| --- | --- | --- | --- |
| Wave 1 | Sequencial | `F01` | Branch `feat/f01-auth-access` -> avaliação independente -> merge em `main` |
| Wave 2 | Sequencial | `F02` | Branch `feat/f02-events-catalog` -> avaliação independente -> merge em `main` |
| Wave 3 | Sequencial | `F03` | Branch `feat/f03-purchases-gateway` -> avaliação independente -> merge em `main` |
| **Wave 4** | **Paralela (worktrees)** | **`F04`, `F05`** | Branches simultâneas `feat/f04-partner-api` e `feat/f05-checkin-dashboard` -> PRs no GitHub -> avaliações independentes -> merge em `main` |
| Wave 5 | Sequencial | `F06` | Branch `feat/f06-event-cancellation` -> avaliação independente -> merge em `main` |

---

## 4. Critérios Cross-Feature (Cobertura de 100% das Arestas do Grafo)

Cada dependência do grafo acima possui pelo menos um critério cross-feature verificável:

| ID | Dependência | Regras | Critério Cross-Feature | Contrato Cobertor |
| --- | --- | --- | --- | --- |
| `XF-01` | `F01 -> F02` | R13 | Middlewares `requireOrganizer` e `requireEventOwner` da F01 impedem que Organizador B, participante ou visitante vejam, editem ou publiquem eventos da F02, inclusive por URL direta `/organizer/events/:id`. | `F02/contract.md` |
| `XF-02` | `F01 -> F03` | R06, R09 | Sessão de participante provida pela F01 vincula compras da vitrine na F03 ao usuário autenticado e exibe apenas seus próprios ingressos em `/my-tickets`. | `F03/contract.md` |
| `XF-03` | `F02 -> F03` | R03, R05, R06 | Evento publicado na F02 tem vagas consumidas por compras `pending`/`confirmed` da F03, bloqueia redução de lotação abaixo de `occupiedSeats` na F02 e preserva o preço histórico (`price_paid_cents`) na F03 após edição de preço na F02. | `F03/contract.md` |
| `XF-04` | `F01 -> F04` | — | Middleware `requirePartnerApiKey` da F01 protege todas as 3 rotas da F04 retornando `401 {"error":"unauthorized"}` na ausência ou erro da chave `X-Api-Key`. | `F04/contract.md` |
| `XF-05` | `F02 -> F04` | R02, R05 | Eventos `draft` da F02 não aparecem em `GET /api/partner/events` e falham com `404 {"error":"event_not_available"}` na F04; ao publicar na F02, passam a aparecer com `priceCents` e `availableSeats` corretos. | `F04/contract.md` |
| `XF-06` | `F03 -> F04` | R05, R06, R07, R08 | Compras pela API (F04) executam o motor concorrente e gateway da F03: ocupam vaga imediatamente (refletindo `Ingressos esgotados` na vitrine), garantem 5x `202` e 25x `409` sob 30 requisições simultâneas em lotação 5, liberam vaga quando recusadas e permitem consultar ingressos da vitrine em `GET /api/partner/tickets/:id`. | `F04/contract.md` |
| `XF-07` | `F01 -> F05` | R13 | `requireEventOwner` da F01 impede que outro organizador, participante ou visitante consulte o painel ou execute check-in na F05 via URL direta do evento. | `F05/contract.md` |
| `XF-08` | `F02 -> F05` | R04, R05, R12 | A página de gestão `/organizer/events/:id` da F02 integra o formulário de check-in e o painel da F05 refletindo alterações de lotação e preço feitas na F02. | `F05/contract.md` |
| `XF-09` | `F03 -> F05` | R03, R09, R10, R12 | Ingressos comprados via vitrine (F03) e API (F04 sobre F03) com seus códigos, status e `price_paid_cents` alimentam corretamente o check-in (R10) e a receita/contadores do painel da F05 (R12), incluindo compras feitas antes e depois de mudança de preço. | `F05/contract.md` |
| `XF-10` | `F02 -> F06` | R02, R11 | Cancelar evento na F06 remove o evento da vitrine da F02 e bloqueia edição e republicação na F02. | `F06/contract.md` |
| `XF-11` | `F03 -> F06` | R08, R11 | Cancelar evento na F06 transiciona ingressos `confirmed -> refunded` e `pending -> cancelled` na F03 em até 10s, e callback tardio do gateway da F03 (cartão `0003` após 45s) não altera o status `cancelled`. | `F06/contract.md` |
| `XF-12` | `F04 -> F06` | R11 | Após cancelamento na F06, o evento desaparece de `GET /api/partner/events`, `POST /api/partner/events/:id/purchases` retorna `404 {"error":"event_not_available"}` e `GET /api/partner/tickets/:id` exibe `refunded`/`cancelled`. | `F06/contract.md` |
| `XF-13` | `F05 -> F06` | R05, R10, R11, R12 | Após cancelamento na F06, o check-in da F05 retorna `Evento cancelado` e o painel da F05 exibe `Confirmados: 0`, `Pendentes: 0`, `Check-ins: 0`, `Vagas disponíveis: 0`, `Receita: R$ 0,00` e `Estornados: N`. | `F06/contract.md` |

---

## 5. Rastreabilidade de Regras (R01–R13)

| Regra | Critérios no PRD |
| --- | --- |
| R01 | `AC-F02-01` |
| R02 | `AC-F02-02`, `AC-F04-01`, `XF-05`, `XF-10` |
| R03 | `AC-F02-03`, `AC-F05-02`, `XF-03`, `XF-09` |
| R04 | `AC-F02-04`, `XF-08` |
| R05 | `AC-F02-03`, `AC-F03-01`, `AC-F03-03`, `AC-F04-01`, `AC-F05-02`, `AC-F06-03`, `XF-03`, `XF-05`, `XF-06`, `XF-08`, `XF-13` |
| R06 | `AC-F03-01`, `AC-F04-02`, `XF-02`, `XF-03`, `XF-06` |
| R07 | `AC-F03-02`, `AC-F04-02`, `XF-06` |
| R08 | `AC-F03-03`, `AC-F04-02`, `AC-F06-02`, `XF-06`, `XF-11` |
| R09 | `AC-F03-04`, `AC-F04-03`, `XF-02`, `XF-09` |
| R10 | `AC-F05-01`, `AC-F06-03`, `XF-09`, `XF-13` |
| R11 | `AC-F06-01`, `AC-F06-02`, `AC-F06-03`, `XF-10`, `XF-11`, `XF-12`, `XF-13` |
| R12 | `AC-F05-02`, `AC-F06-03`, `XF-08`, `XF-09`, `XF-13` |
| R13 | `AC-F01-03`, `AC-F01-04`, `AC-F02-04`, `XF-01`, `XF-07` |

---

## 6. Fora de Escopo

- Deploy em nuvem ou qualquer ambiente além da execução local via Docker.
- Integração com gateway de pagamento real, envio de e-mails ou notificações push/SMS.
- Aplicativo mobile nativo ou requisitos de acabamento visual/design avançado.
- Cadastro de organizadores pela interface do produto (apenas via seed).
- Compra de múltiplos ingressos por pedido, mapa de assentos numerados, cancelamento individual ou transferência de ingresso pelo participante.
- Atualização em tempo real por WebSockets/SSE (recarregar a página para visualizar status atualizado é suficiente).
- Suporte a múltiplos fusos horários por evento (utiliza-se fuso padrão consistente `America/Sao_Paulo`).
