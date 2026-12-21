# Contract — F04: API de Parceiros

## Pré-requisitos de Ambiente
- `F01`, `F02` e `F03` mergeadas na `main` e aprovadas.
- Ambiente subido com `./scripts/up.sh` em `http://localhost:3000`.
- Chave de parceiro padrão `KEY=catraca-partner-key-2026`.

## Itens Verificáveis

| ID | Descrição | Comando / Efeito Observável | Critério de Aprovação |
| --- | --- | --- | --- |
| `C-F04-01` | Autenticação `X-Api-Key` nas 3 rotas (XF-04) | `curl` sem header e com `X-Api-Key: errada` em `GET /api/partner/events`, `POST /api/partner/events/x/purchases` e `GET /api/partner/tickets/x` | Todas retornam HTTP `401` com `{"error":"unauthorized"}`. |
| `C-F04-02` | Listagem apenas de eventos publicados com `availableSeats` (R02, R05, XF-05) | Criar evento rascunho -> `GET /api/partner/events` -> publicar -> `GET /api/partner/events` | Rascunho ausente; publicado presente com `id`, `name`, `startsAt`, `priceCents`, `availableSeats` corretos. |
| `C-F04-03` | Ordem de erros da compra: `422 -> 404 -> 409 -> 202` (R06, R07) | `POST` com `cardNumber:"123"` (mesmo para evento inexistente), depois payload válido em evento inexistente/rascunho, depois em evento esgotado, depois em evento com vaga | Retorna respectivamente `422 {"error":"invalid_request"}`, `404 {"error":"event_not_available"}`, `409 {"error":"sold_out"}`, `202 {"ticketId","code","status":"pending"}`. |
| `C-F04-04` | Consulta de ingresso de qualquer canal e `404` (R09, XF-06) | `GET /api/partner/tickets/:id` para ingresso da API, ingresso comprado na vitrine e ID inexistente | `200` com `{ticketId, code, eventId, status, checkedIn}` para ambos os canais; `404 {"error":"ticket_not_found"}` para inexistente. |
| `C-F04-05` | Gateway assíncrono e liberação de vaga via API (R05, R08, XF-06) | Comprar com cartão `0001` (confirma em <=5s) e `0002` (ocupa vaga enquanto `pending`, depois vira `declined` e libera `availableSeats`) | Status evolui corretamente e `availableSeats` reflete ocupação e liberação. |
| `C-F04-06` | Concorrência R07 via API: 30 compras simultâneas em lotação 5 (2 rodadas) (R07, XF-06) | `seq 30 \| xargs -P 30 ... curl POST /api/partner/events/$E/purchases` em 2 eventos novos de lotação 5 | Em ambas as rodadas: exatamente `5` respostas `202` e `25` respostas `409`; após 5s, 5 ingressos `confirmed` e `availableSeats: 0`. |
| `C-F04-07` | Gates do projeto passam | `./scripts/gates.sh` | Exit code 0 (typecheck + lint + todos os testes passando). |

## Mapeamento PRD -> Contrato

| Critério no PRD | Itens do Contrato |
| --- | --- |
| `AC-F04-01` (R02, R05) | `C-F04-02` |
| `AC-F04-02` (R06, R07, R08) | `C-F04-03`, `C-F04-05`, `C-F04-06` |
| `AC-F04-03` (R09) | `C-F04-04` |
| `XF-04` (`F01 -> F04`) | `C-F04-01` |
| `XF-05` (`F02 -> F04`, R02, R05) | `C-F04-02`, `C-F04-03` |
| `XF-06` (`F03 -> F04`, R05, R06, R07, R08) | `C-F04-04`, `C-F04-05`, `C-F04-06`, `C-F04-07` |
