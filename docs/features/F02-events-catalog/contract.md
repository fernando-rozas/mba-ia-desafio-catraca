# Contract — F02: Gestão de Eventos e Vitrine Pública

## Pré-requisitos de Ambiente
- `F01` mergeada na `main` e aprovada.
- Ambiente subido com `./scripts/up.sh` em `http://localhost:3000`.

## Itens Verificáveis

| ID | Descrição | Comando / Efeito Observável | Critério de Aprovação |
| --- | --- | --- | --- |
| `C-F02-01` | Rejeição de data no passado e campos inválidos (R01) | Como Organizador A, `POST /organizer/events` com data de ontem, lotação `0` ou preço `0` | HTTP `400`, mensagem de erro clara, nenhum evento inserido no banco. Também rejeita data no passado ao editar. |
| `C-F02-02` | Evento nasce rascunho e fica oculto até publicação (R02) | Organizador A cria evento futuro -> visitante consulta `GET /` -> Organizador A publica -> visitante consulta `GET /` | Antes de publicar, evento NÃO aparece em `GET /`; após `POST /organizer/events/:id/publish`, aparece na vitrine com preço e vagas disponíveis. |
| `C-F02-03` | Edição de lotação e preço respeita vagas ocupadas (R03, R05) | Com ingressos ocupando vagas no banco/teste, tenta reduzir lotação abaixo de `occupiedSeats`, depois aumenta lotação e altera preço | Redução abaixo das vagas ocupadas é rejeitada (`400`); aumento e troca de preço são aceitos sem alterar `price_paid_cents` de ingressos existentes. |
| `C-F02-04` | URL dedicada de gestão e isolamento entre organizadores (R04, R13, XF-01) | Organizador A acessa `/organizer/events/:id`; Organizador B acessa `/organizer/events` e `/organizer/events/:id` de A; participante e visitante acessam `/organizer/events/:id` | A vê e edita seu evento na URL própria; B não vê evento de A na lista nem na URL direta (sem vazar nome ou dados); participante recebe `403`; visitante recebe `302` para `/login`. |
| `C-F02-05` | Gates do projeto passam | `./scripts/gates.sh` | Exit code 0 (typecheck + lint + testes F01 e F02 passando). |

## Mapeamento PRD -> Contrato

| Critério no PRD | Itens do Contrato |
| --- | --- |
| `AC-F02-01` (R01) | `C-F02-01` |
| `AC-F02-02` (R02) | `C-F02-02` |
| `AC-F02-03` (R03, R05) | `C-F02-03` |
| `AC-F02-04` (R04, R13) | `C-F02-04` |
| `XF-01` (`F01 -> F02`, R13) | `C-F02-04`, `C-F02-05` |
