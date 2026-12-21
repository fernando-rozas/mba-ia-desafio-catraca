# Catraca — MVP de Venda de Ingressos em Modo Agente

Plataforma para venda e operação de ingressos de eventos pequenos (shows em bar, workshops, meetups), construída de ponta a ponta em modo agente com **Spec-Driven Development (SDD)**, **Harness Engineering**, entrega em **waves** (incluindo wave paralela via worktrees + PRs) e **avaliação independente por agente separado do implementador**.

## Como rodar

### Pré-requisitos
- Linux ou macOS
- Docker (com Docker Compose v2)
- Git
- Node.js LTS (apenas se desejar comandos locais fora do container; os scripts de harness rodam integralmente em Docker)

### Comandos

```bash
# Subir tudo (PostgreSQL, migrations, seed idempotente e app)
./scripts/up.sh

# Rodar todos os gates (typecheck, lint e testes automatizados em banco isolado)
./scripts/gates.sh

# Derrubar tudo (encerra containers e libera portas)
./scripts/down.sh
```

## Endereços

- **Produto (`$WEB`):** `http://localhost:3000`
- **API de Parceiros (`$API`):** `http://localhost:3000`

## Credenciais (Seed)

| Perfil | E-mail | Senha |
| --- | --- | --- |
| Organizador A | `org-a@catraca.local` | `OrganizadorA123!` |
| Organizador B | `org-b@catraca.local` | `OrganizadorB123!` |
| Participante (seed) | `participante@catraca.local` | `Participante123!` |

- **Chave da API de Parceiros (`X-Api-Key`):** `catraca-partner-key-2026`

## Mapa dos Artefatos

- **Entrada para agentes:** [AGENTS.md](./AGENTS.md) (referenciado por [CLAUDE.md](./CLAUDE.md) e [GEMINI.md](./GEMINI.md))
- **PRD:** [docs/PRD.md](./docs/PRD.md)
- **Estado do projeto:** [docs/project-state.json](./docs/project-state.json)
- **Features (spec, plano, contrato e relatórios de avaliação):**
  - `F01`: [docs/features/F01-auth-access/](./docs/features/F01-auth-access/)
  - `F02`: [docs/features/F02-events-catalog/](./docs/features/F02-events-catalog/)
  - `F03`: [docs/features/F03-purchases-gateway/](./docs/features/F03-purchases-gateway/)
  - `F04`: [docs/features/F04-partner-api/](./docs/features/F04-partner-api/)
  - `F05`: [docs/features/F05-checkin-dashboard/](./docs/features/F05-checkin-dashboard/)
  - `F06`: [docs/features/F06-event-cancellation/](./docs/features/F06-event-cancellation/)
- **PRs da Wave Paralela (Wave 4 — F04 e F05):** *(links serão preenchidos após integração da Wave 4)*

## Decisões Técnicas

*(Seção detalhada será atualizada conforme as waves forem entregues e validadas.)*
