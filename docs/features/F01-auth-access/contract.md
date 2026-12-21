# Contract — F01: Plataforma, Banco de Dados, Auth e Controle de Acesso

## Pré-requisitos de Ambiente
- Docker e Docker Compose operacionais.
- Ambiente subido via `./scripts/up.sh` respondendo em `http://localhost:3000`.
- Nenhum segredo externo necessário (`PAYMENT_GATEWAY_MODE=simulated`).

## Itens Verificáveis

| ID | Descrição | Comando / Efeito Observável | Critério de Aprovação |
| --- | --- | --- | --- |
| `C-F01-01` | Subida limpa e saúde da aplicação | `./scripts/up.sh && curl -sf http://localhost:3000/health` | Exit code 0; HTTP `200` com `{"status":"ok"}`. |
| `C-F01-02` | Idempotência da seed e restart | `./scripts/down.sh && ./scripts/up.sh` e consulta de usuários no banco | Sobe sem erro; exatamente 3 usuários de seed (`org-a@catraca.local`, `org-b@catraca.local`, `participante@catraca.local`) sem duplicatas. |
| `C-F01-03` | Cadastro, login e logout de participante | `POST /signup` com novo participante -> cookie de sessão -> `POST /logout` -> `POST /login` com novas credenciais | Participante criado com role `participant`, consegue autenticar e encerrar sessão; sem opção de cadastrar organizador na UI. |
| `C-F01-04` | Login de organizador da seed | `POST /login` com `org-a@catraca.local` / `OrganizadorA123!` | Redireciona para área de organizador com cookie de sessão válido. |
| `C-F01-05` | Bloqueio de acesso a `/organizer/*` para visitante e participante (R13) | `GET /organizer/events` sem cookie e com cookie de participante | Visitante recebe redirect `302` para `/login`; participante recebe `403` sem dados de organizador. |
| `C-F01-06` | `requireEventOwner` bloqueia outro organizador sem vazar dados (R13) | Teste automatizado + acesso de Organizador B a evento de Organizador A | Retorna `403`/`404` e corpo da resposta não contém nome ou dados do evento de A. |
| `C-F01-07` | `requirePartnerApiKey` retorna `401 unauthorized` | Teste automatizado e chamada HTTP sem `X-Api-Key` e com chave inválida | HTTP `401` com corpo exato `{"error":"unauthorized"}`. |
| `C-F01-08` | Gates do projeto passam | `./scripts/gates.sh` | Exit code 0 (typecheck + lint + vitest passando). |

## Mapeamento PRD -> Contrato

| Critério no PRD | Itens do Contrato |
| --- | --- |
| `AC-F01-01` | `C-F01-01`, `C-F01-02`, `C-F01-08` |
| `AC-F01-02` | `C-F01-03`, `C-F01-04` |
| `AC-F01-03` (R13) | `C-F01-05` |
| `AC-F01-04` (R13) | `C-F01-06` |
| `AC-F01-05` | `C-F01-07` |
