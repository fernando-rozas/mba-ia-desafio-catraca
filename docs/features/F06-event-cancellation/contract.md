# Contract — F06: Cancelamento Irreversível de Evento e Estorno

## Pré-requisitos de Ambiente
- `F01`, `F02`, `F03`, `F04` e `F05` mergeadas na `main` e aprovadas.
- Ambiente subido com `./scripts/up.sh` em `http://localhost:3000` (modo padrão com atrasos reais do gateway).

## Itens Verificáveis

| ID | Descrição | Comando / Efeito Observável | Critério de Aprovação |
| --- | --- | --- | --- |
| `C-F06-01` | Cancelamento irreversível, remoção da vitrine e bloqueio de edição/republicação (R02, R11, XF-10) | Organizador A publica evento E3, chama `POST /organizer/events/$E3/cancel`, verifica `GET /`, `GET /organizer/events/$E3` e tenta `POST /organizer/events/$E3/edit` e `/publish` | E3 desaparece da vitrine; página de gestão não exibe formulário de edição; tentativas POST de edição/publicação são rejeitadas. |
| `C-F06-02` | Estorno de confirmados e cancelamento de pendentes em <=10s + imunidade a resposta tardia (R08, R11, XF-11) | Em E3 publicado: comprar T5 com cartão `4000000000000003` (30–40s) e T6 com `4000000000000001` (2–5s); aguardar T6 virar `confirmed`; antes de 30s de T5, cancelar E3; checar em <=10s e novamente após 45s de T5 | Em até 10s, T6 = `refunded` e T5 = `cancelled`. Após 45s de T5, T5 continua `cancelled` (não virou `confirmed`). |
| `C-F06-03` | Integração com API de Parceiros após cancelamento (R11, XF-12) | Após cancelar E3: `GET /api/partner/events`, `POST /api/partner/events/$E3/purchases`, `GET /api/partner/tickets/$T5` e `$T6` | E3 ausente em `GET /api/partner/events`; compra retorna `404 {"error":"event_not_available"}`; tickets retornam `cancelled` e `refunded`. |
| `C-F06-04` | Integração com Check-in e Painel após cancelamento (R05, R10, R11, R12, XF-13) | Em E3 cancelado: submeter código C6 (de T6) no check-in e inspecionar o painel em `GET /organizer/events/$E3` | Check-in exibe `Evento cancelado`; painel exibe `Confirmados` = `0`, `Pendentes` = `0`, `Check-ins` = `0`, `Vagas disponíveis` = `0`, `Receita` = `R$ 0,00`, `Estornados` = `1`. |
| `C-F06-05` | Gates do projeto passam | `./scripts/gates.sh` | Exit code 0 (typecheck + lint + toda a suíte F01–F06 passando). |

## Mapeamento PRD -> Contrato

| Critério no PRD | Itens do Contrato |
| --- | --- |
| `AC-F06-01` (R11) | `C-F06-01` |
| `AC-F06-02` (R08, R11) | `C-F06-02` |
| `AC-F06-03` (R05, R10, R11, R12) | `C-F06-04` |
| `XF-10` (`F02 -> F06`, R02, R11) | `C-F06-01` |
| `XF-11` (`F03 -> F06`, R08, R11) | `C-F06-02` |
| `XF-12` (`F04 -> F06`, R11) | `C-F06-03` |
| `XF-13` (`F05 -> F06`, R05, R10, R11, R12) | `C-F06-04`, `C-F06-05` |
