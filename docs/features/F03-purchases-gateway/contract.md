# Contract — F03: Motor de Compras, Concorrência e Gateway Simulado

## Pré-requisitos de Ambiente
- `F01` e `F02` mergeadas na `main` e aprovadas.
- Ambiente subido com `./scripts/up.sh` em `http://localhost:3000` (modo padrão com atrasos reais do gateway).

## Itens Verificáveis

| ID | Descrição | Comando / Efeito Observável | Critério de Aprovação |
| --- | --- | --- | --- |
| `C-F03-01` | Compra na vitrine nasce `pendente`, ocupa vaga e confirma com `0001` (R05, R06, R08, R09, XF-02) | Participante logado envia `POST /events/:id/purchase` com cartão `4000000000000001`; consulta imediata em `GET /my-tickets` e nova consulta após 5s | Resposta imediata sem esperar gateway; ingresso aparece `pendente` com nome do evento e código único; vagas disponíveis caem em 1; em até 5s passa a `confirmado`. Outro participante não vê esse ingresso. |
| `C-F03-02` | Cartão inválido rejeitado antes de criar ingresso (R06) | `POST /events/:id/purchase` com `cardNumber=123` | Rejeitado com erro; nenhum registro criado na tabela `tickets` e vagas disponíveis inalteradas. |
| `C-F03-03` | Recusa do gateway libera vaga (R05, R08) | Compra com cartão final `0002` (ou `9999`) ocupa vaga enquanto `pendente` e após 2–5s vira `recusado` | Durante `pendente`, `availableSeats` diminui; após resposta do gateway, status vira `recusado` e `availableSeats` volta ao valor anterior. |
| `C-F03-04` | `Ingressos esgotados` na vitrine e concorrência R07 (R07) | Evento de lotação 1 esgotado na vitrine + teste automatizado de 30 compras simultâneas em lotação 5 (2 rodadas) | Vitrine exibe `Ingressos esgotados`; rajada concorrente cria exatamente 5 ingressos e retorna 25 `SoldOutError` em ambas as rodadas. |
| `C-F03-05` | Integração F02 -> F03: lotação e preço histórico (R03, R05, XF-03) | Com 1 ingresso `pending`/`confirmed` em evento de lotação 2 e R$ 100,00: tenta reduzir lotação para 0 (ou 1 com 2 ocupadas) e altera preço para R$ 150,00 comprando 2º ingresso | Redução abaixo das vagas ocupadas é rejeitada; 1º ingresso mantém `price_paid_cents = 10000` e 2º recebe `15000`. |
| `C-F03-06` | Gates do projeto passam | `./scripts/gates.sh` | Exit code 0 (typecheck + lint + testes F01, F02, F03 passando). |

## Mapeamento PRD -> Contrato

| Critério no PRD | Itens do Contrato |
| --- | --- |
| `AC-F03-01` (R05, R06) | `C-F03-01`, `C-F03-02` |
| `AC-F03-02` (R07) | `C-F03-04` |
| `AC-F03-03` (R05, R08) | `C-F03-01`, `C-F03-03`, `C-F03-06` |
| `AC-F03-04` (R09) | `C-F03-01` |
| `XF-02` (`F01 -> F03`, R06, R09) | `C-F03-01` |
| `XF-03` (`F02 -> F03`, R03, R05, R06) | `C-F03-05` |
