# Catraca — MVP de Venda de Ingressos em Modo Agente

Plataforma para venda e operação de ingressos de eventos pequenos (shows em bar, workshops, meetups), construída do zero em modo agente com **Spec-Driven Development (SDD)**, **Harness Engineering**, entrega em **waves** (incluindo wave paralela em git worktrees integrada por PRs no GitHub) e **avaliação independente por agente separado do implementador**.

---

## Como rodar

### Pré-requisitos
- Linux ou macOS
- Docker (com Docker Compose v2)
- Git
- Node.js LTS (opcional para desenvolvimento local; os comandos de subir, derrubar e gates executam integralmente em containers Docker, funcionando diretamente a partir de um clone limpo)

### Comandos

Execute a partir da raiz do repositório:

```bash
# 1. Subir ambiente completo (PostgreSQL 16 + App + migrations + seed idempotente)
./scripts/up.sh

# 2. Rodar todos os gates (typecheck + lint + testes automatizados em banco isolado)
./scripts/gates.sh

# 3. Derrubar tudo que a subida iniciou (encerra containers e libera todas as portas)
./scripts/down.sh
```

> **Modo padrão:** O produto sobe e vende utilizando o **gateway de pagamento simulado** (`PAYMENT_GATEWAY_MODE=simulated`), sem nenhuma chave externa, obedecendo integralmente aos atrasos do brief (`0001`/`0002`/outros: 2–5s; `0003`/`0004`: 30–40s).
>
> **Seed idempotente:** Derrubar (`./scripts/down.sh`) e subir novamente (`./scripts/up.sh`) executa migrations e seed sem erro e sem duplicar registros. Para zerar também o volume do banco, use `./scripts/down.sh --clean`.

---

## Endereços

- **Produto (`$WEB`):** `http://localhost:3000`
- **API de Parceiros (`$API`):** `http://localhost:3000`

Principais rotas da interface:
- Vitrine pública: `http://localhost:3000/`
- Cadastro de participante: `http://localhost:3000/signup`
- Login: `http://localhost:3000/login`
- Meus ingressos (participante): `http://localhost:3000/my-tickets`
- Área do organizador: `http://localhost:3000/organizer/events`
- Página dedicada de gestão do evento: `http://localhost:3000/organizer/events/{eventId}`

Rotas da API de Parceiros (exigem header `X-Api-Key`):
- `GET http://localhost:3000/api/partner/events`
- `POST http://localhost:3000/api/partner/events/{eventId}/purchases`
- `GET http://localhost:3000/api/partner/tickets/{ticketId}`

---

## Credenciais

Contas provisionadas automaticamente pela seed idempotente na subida do ambiente:

| Perfil | Nome | E-mail | Senha |
| --- | --- | --- | --- |
| Organizador A | Organizador A | `org-a@catraca.local` | `OrganizadorA123!` |
| Organizador B | Organizador B | `org-b@catraca.local` | `OrganizadorB123!` |
| Participante (seed) | Participante Seed | `participante@catraca.local` | `Participante123!` |

- **Chave da API de Parceiros (`$KEY`, header `X-Api-Key`):** `catraca-partner-key-2026`

---

## Mapa dos Artefatos

- **Porta de entrada dos agentes:** [AGENTS.md](./AGENTS.md) *(referenciado por [CLAUDE.md](./CLAUDE.md) e [GEMINI.md](./GEMINI.md))*
- **PRD (features, Provides/Consumes, grafo, waves, critérios cross-feature `XF-01`..`XF-13`, rastreabilidade `R01`..`R13` e fora de escopo):** [docs/PRD.md](./docs/PRD.md)
- **Estado do projeto:** [docs/project-state.json](./docs/project-state.json)
- **Features (spec, plano, contrato e relatórios de avaliação imutáveis):**
  - **F01 — Plataforma, Banco de Dados, Auth e Controle de Acesso (Wave 1):** [docs/features/F01-auth-access/](./docs/features/F01-auth-access/)
    - [spec.md](./docs/features/F01-auth-access/spec.md) | [plan.md](./docs/features/F01-auth-access/plan.md) | [contract.md](./docs/features/F01-auth-access/contract.md) | [eval-20261221-135110.md](./docs/features/F01-auth-access/reports/eval-20261221-135110.md)
  - **F02 — Gestão de Eventos e Vitrine Pública (Wave 2):** [docs/features/F02-events-catalog/](./docs/features/F02-events-catalog/)
    - [spec.md](./docs/features/F02-events-catalog/spec.md) | [plan.md](./docs/features/F02-events-catalog/plan.md) | [contract.md](./docs/features/F02-events-catalog/contract.md) | [eval-20261221-170236.md](./docs/features/F02-events-catalog/reports/eval-20261221-170236.md)
  - **F03 — Motor de Compras, Concorrência e Gateway Simulado (Wave 3):** [docs/features/F03-purchases-gateway/](./docs/features/F03-purchases-gateway/)
    - [spec.md](./docs/features/F03-purchases-gateway/spec.md) | [plan.md](./docs/features/F03-purchases-gateway/plan.md) | [contract.md](./docs/features/F03-purchases-gateway/contract.md) | [eval-20261221-171237.md](./docs/features/F03-purchases-gateway/reports/eval-20261221-171237.md)
  - **F04 — API de Parceiros (Wave 4 — Paralela):** [docs/features/F04-partner-api/](./docs/features/F04-partner-api/)
    - [spec.md](./docs/features/F04-partner-api/spec.md) | [plan.md](./docs/features/F04-partner-api/plan.md) | [contract.md](./docs/features/F04-partner-api/contract.md) | [eval-20261221-172838.md](./docs/features/F04-partner-api/reports/eval-20261221-172838.md)
  - **F05 — Check-in e Painel do Evento (Wave 4 — Paralela):** [docs/features/F05-checkin-dashboard/](./docs/features/F05-checkin-dashboard/)
    - [spec.md](./docs/features/F05-checkin-dashboard/spec.md) | [plan.md](./docs/features/F05-checkin-dashboard/plan.md) | [contract.md](./docs/features/F05-checkin-dashboard/contract.md) | [eval-20261221-174027.md](./docs/features/F05-checkin-dashboard/reports/eval-20261221-174027.md)
  - **F06 — Cancelamento Irreversível de Evento e Estorno (Wave 5):** [docs/features/F06-event-cancellation/](./docs/features/F06-event-cancellation/)
    - [spec.md](./docs/features/F06-event-cancellation/spec.md) | [plan.md](./docs/features/F06-event-cancellation/plan.md) | [contract.md](./docs/features/F06-event-cancellation/contract.md) | [eval-20261221-175204.md](./docs/features/F06-event-cancellation/reports/eval-20261221-175204.md)
- **PRs da Wave Paralela (Wave 4 — implementadas simultaneamente em worktrees separados com timestamps de commits sobrepostos):**
  - `F04 (API de Parceiros)`: https://github.com/fernando-rozas/mba-ia-desafio-catraca/pull/1
  - `F05 (Check-in e Painel do Evento)`: https://github.com/fernando-rozas/mba-ia-desafio-catraca/pull/2

---

## Decisões

### 1. Stack e Arquitetura
- **Node.js 22 LTS + TypeScript (`strict: true`) + Express (SSR HTML + API JSON) + PostgreSQL 16 em Docker Compose.**
- **Por quê:**
  - A aplicação e o banco rodam inteiramente em containers (`app` e `db`), sem dependência de instalação prévia no host além de Docker e Git, e sem expor a porta `5432` no host (evitando conflitos de porta local e permitindo gates paralelos em worktrees distintos).
  - Um servidor unificado em `http://localhost:3000` atende vitrine, área de organizador e API de parceiros com HTML renderizado no servidor (alinhado à premissa do brief de que recarregar a página reflete o estado atualizado, sem complexidade desnecessária de SPA/hidratação).
  - Separação modular por feature sob `src/modules/` (`auth`, `events`, `purchases`, `partner`, `checkin`, `cancellation`), com extensões explícitas em `src/modules/events/extensions.ts` para desacoplar a vitrine e a página de gestão entre waves.

### 2. Garantia da Regra `R07` sob Concorrência
- Toda compra em `src/modules/purchases/service.ts` (`createPurchase`) executa dentro de uma transação PostgreSQL com **lock pessimista a nível de linha** no evento:
  1. `SELECT id, capacity, status, price_cents FROM events WHERE id = $1 FOR UPDATE` — serializa todas as compras simultâneas para o mesmo evento no banco (sem bloquear eventos distintos).
  2. Verifica `status === 'published'` (caso contrário, `ROLLBACK` + `event_not_available`).
  3. Conta vagas ocupadas (`SELECT COUNT(*)::int FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')`).
  4. Se `occupied >= capacity`, faz `ROLLBACK` e retorna `sold_out` (`409` na API / `Ingressos esgotados` na vitrine).
  5. Insere o ingresso como `pending` gravando `price_paid_cents = event.price_cents` (snapshot de `R03`) e executa `COMMIT`.
- O pool `pg` usa `max: 50` conexões para acomodar rajadas concorrentes (30+ requisições simultâneas) sem timeouts, e tanto a edição de lotação (`R03`) quanto o cancelamento (`R11`) também adquirem `SELECT ... FOR UPDATE` na linha do evento, impedindo condições de corrida entre compra, redução de lotação e cancelamento.
- **Prova:** validado tanto nos testes automatizados (`tests/f03-purchases-gateway.test.ts` e `tests/f04-partner-api.test.ts`) quanto em rajadas HTTP reais de 30 requisições simultâneas (`xargs -P 30 curl`) em múltiplos eventos novos de lotação 5, resultando consistentemente em exatamente `5` respostas `202` e `25` respostas `409`.

### 3. Implementação Assíncrona do Gateway Simulado e Imunidade Pós-Cancelamento
- Após o `COMMIT` da compra em estado `pending`, `scheduleGatewayPayment` (`src/modules/purchases/gateway.ts`) agenda um timer assíncrono não bloqueante (retornando `202` / redirect imediatamente, conforme `R06`) respeitando os finais do cartão de 16 dígitos (`0001`: aprovado 2–5s; `0002`: recusado 2–5s; `0003`: aprovado 30–40s; `0004`: recusado 30–40s; outros: recusado 2–5s). Os atrasos só são reduzidos via variáveis de ambiente `GATEWAY_*_MS` na execução dos testes automatizados (`scripts/gates.sh`).
- Quando o gateway responde, a transição usa uma **guarda condicional atômica no banco**:
  ```sql
  UPDATE tickets
  SET status = $1, updated_at = NOW()
  WHERE id = $2 AND status = 'pending'
  ```
- Como o cancelamento (`R11`, em `src/modules/cancellation/service.ts`) adquire `FOR UPDATE` no evento e converte atomicamente `confirmed -> refunded` e `pending -> cancelled` em poucos milissegundos, qualquer resposta tardia do gateway (ex.: cartão `0003` chegando após 30–40s) encontra `status = 'cancelled'`, atualiza `0` linhas e nunca altera um ingresso já cancelado ou estornado.

### 4. Isolamento entre Implementador e Avaliador
- Cada feature (`F01` a `F06`) foi implementada por um subagente dedicado (`implementer`) e avaliada por um **subagente independente (`evaluator`) instanciado em conversa nova com contexto completamente vazio**, sem acesso ao histórico do implementador.
- O avaliador lê exclusivamente `AGENTS.md` e o `contract.md` da feature, constrói e executa verificações contra o ambiente Docker real (com atrasos padrão do gateway), tem proibição estrita de alterar código-fonte/testes e produz um relatório de avaliação novo em `docs/features/<feature>/reports/eval-*.md` contendo data, commit avaliado, ferramenta/modelo e veredito com evidência por item.
- Cada relatório é commitado em um único commit e **nunca alterado depois** (verificável via `git log --format="%h %ad" --date=iso -- <relatorio>`).
