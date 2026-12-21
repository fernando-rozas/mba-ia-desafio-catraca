# Contract — F05: Check-in e Painel do Evento

## Pré-requisitos de Ambiente
- `F01`, `F02` e `F03` mergeadas na `main` e aprovadas.
- Ambiente subido com `./scripts/up.sh` em `http://localhost:3000`.

## Itens Verificáveis

| ID | Descrição | Comando / Efeito Observável | Critério de Aprovação |
| --- | --- | --- | --- |
| `C-F05-01` | Mensagens exatas e precedência do check-in (R10, XF-09) | `POST /organizer/events/:id/checkin` com: (a) código confirmado, (b) mesmo código de novo, (c) código pendente/recusado, (d) código inexistente `ZZZZZZZZ`, (e) código válido de outro evento, (f) código de evento cancelado | Retorna literalmente: (a) `Entrada liberada`, (b) `Ingresso já utilizado`, (c) `Ingresso não confirmado`, (d) `Ingresso inválido para este evento`, (e) `Ingresso inválido para este evento`, (f) `Evento cancelado`. |
| `C-F05-02` | Painel com receita histórica e contadores exatos (R03, R05, R12, XF-08, XF-09) | Evento com 2 confirmados a R$ 100,00, alteração para R$ 150,00, +1 confirmado a R$ 150,00 (misturando vitrine e canal parceiro), 1 check-in realizado; consultar `GET /organizer/events/:id` | Painel exibe `Confirmados` = `3`, `Pendentes` = `0`, `Check-ins` = `1`, `Vagas disponíveis` = `0`, `Receita` = `R$ 350,00`, `Estornados` = `0`. |
| `C-F05-03` | `checkedIn` persistido no banco/ingresso | Consultar registro do ingresso após `Entrada liberada` | `checked_in = true` (refletido em `GET /api/partner/tickets/:id` quando F04 estiver integrada). |
| `C-F05-04` | Proteção de acesso ao painel e check-in (R13, XF-07) | Organizador B, participante e visitante tentam `GET /organizer/events/:id` e `POST /organizer/events/:id/checkin` de evento do Organizador A | Bloqueados (`403`/`302`), sem vazar nenhum número do painel nem permitir check-in. |
| `C-F05-05` | Gates do projeto passam | `./scripts/gates.sh` | Exit code 0 (typecheck + lint + todos os testes passando). |

## Mapeamento PRD -> Contrato

| Critério no PRD | Itens do Contrato |
| --- | --- |
| `AC-F05-01` (R10) | `C-F05-01`, `C-F05-03` |
| `AC-F05-02` (R03, R05, R12) | `C-F05-02` |
| `XF-07` (`F01 -> F05`, R13) | `C-F05-04` |
| `XF-08` (`F02 -> F05`, R04, R05, R12) | `C-F05-02` |
| `XF-09` (`F03 -> F05`, R03, R09, R10, R12) | `C-F05-01`, `C-F05-02`, `C-F05-03`, `C-F05-05` |
