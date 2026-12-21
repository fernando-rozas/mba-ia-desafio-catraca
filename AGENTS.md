# AGENTS.md — Catraca

Porta de entrada oficial para agentes de código, implementadores e avaliadores no repositório **Catraca**.

## Comandos do Harness

Execute sempre a partir da raiz do repositório:

- **Subir ambiente completo (build + PostgreSQL + migrations + seed idempotente + app pronto):**
  ```bash
  ./scripts/up.sh
  ```
- **Derrubar ambiente (encerra containers e libera todas as portas do projeto):**
  ```bash
  ./scripts/down.sh
  ```
  *(Opcional para zerar volume do banco: `./scripts/down.sh --clean`)*
- **Rodar todos os gates (typecheck + lint + testes automatizados em banco isolado `catraca_test`):**
  ```bash
  ./scripts/gates.sh
  ```

## Endereços e Credenciais (Seed Padrão)

- **Produto (`$WEB`):** `http://localhost:3000`
- **API de Parceiros (`$API`):** `http://localhost:3000`
- **Organizador A:** `org-a@catraca.local` / `OrganizadorA123!`
- **Organizador B:** `org-b@catraca.local` / `OrganizadorB123!`
- **Participante (seed):** `participante@catraca.local` / `Participante123!`
- **Chave da API de Parceiros (`X-Api-Key`):** `catraca-partner-key-2026`

## Regras do Projeto e Governança de Agentes

1. **Fonte de verdade:** O comportamento do produto é regido pelas regras `R01` a `R13`, pelo gateway simulado e pelo contrato fixo da API de parceiros descritos em `docs/PRD.md`.
2. **Arquitetura modular:** Cada feature tem módulo dedicado sob `src/modules/` e contratos explícitos de `Provides` / `Consumes`.
3. **Concorrência (`R07`) e Integridade (`R03`, `R11`):**
   - Toda compra (`createPurchase`), edição de lotação e cancelamento de evento deve adquirir lock pessimista `SELECT ... FOR UPDATE` na linha do evento em PostgreSQL dentro de uma transação.
   - Transições assíncronas do gateway simulado DEVEM usar `UPDATE tickets SET status = $1, updated_at = NOW() WHERE id = $2 AND status = 'pending'` para que respostas tardias nunca sobrescrevam ingressos `cancelled` ou `refunded`.
4. **Modo padrão sem chaves externas:** O modo padrão usa `PAYMENT_GATEWAY_MODE=simulated` com atrasos reais do brief (`0001`/`0002`/outros: 2–5s; `0003`/`0004`: 30–40s). Variáveis `GATEWAY_*_MS` só devem ser sobrescritas no ambiente de testes automatizados.
5. **Independência entre Implementador e Avaliador:**
   - Quem implementou uma feature **nunca** a avalia.
   - Cada avaliação é conduzida por um agente com contexto separado/limpo usando o `contract.md` da feature.
   - Cada relatório de avaliação (`docs/features/<feature>/reports/eval-*.md`) é **imutável após o commit que o criou**. Se houver reprovação, corrija em novo commit e gere um **novo** arquivo de relatório.
6. **Estado do projeto:** Mantenha `docs/project-state.json` sincronizado com o status real de cada feature e o caminho exato do relatório de avaliação mais recente.

## Mapa dos Artefatos

- **PRD:** `docs/PRD.md`
- **Estado do projeto:** `docs/project-state.json`
- **Features (spec, plan, contract, reports):**
  - `F01` — `docs/features/F01-auth-access/` (`spec.md`, `plan.md`, `contract.md`, `reports/`)
  - `F02` — `docs/features/F02-events-catalog/` (`spec.md`, `plan.md`, `contract.md`, `reports/`)
  - `F03` — `docs/features/F03-purchases-gateway/` (`spec.md`, `plan.md`, `contract.md`, `reports/`)
  - `F04` — `docs/features/F04-partner-api/` (`spec.md`, `plan.md`, `contract.md`, `reports/`)
  - `F05` — `docs/features/F05-checkin-dashboard/` (`spec.md`, `plan.md`, `contract.md`, `reports/`)
  - `F06` — `docs/features/F06-event-cancellation/` (`spec.md`, `plan.md`, `contract.md`, `reports/`)
- **Harness:** `docker-compose.yml`, `Dockerfile`, `scripts/up.sh`, `scripts/down.sh`, `scripts/gates.sh`
- **Código-fonte:** `src/` (`db/`, `shared/`, `modules/`)
- **Testes automatizados:** `tests/`
