# Plan — F04: API de Parceiros

1. Criar `src/modules/partner/routes.ts` com validação Zod do payload, ordem estrita `401 -> 422 -> 404 -> 409 -> 202` e tratamento de JSON inválido como `422`.
2. Registrar `/api/partner` em `src/app.ts` (respeitando a ordem `requirePartnerApiKey` antes de `express.json()`).
3. Criar `tests/f04-partner-api.test.ts` cobrindo:
   - `401 unauthorized` nas 3 rotas sem chave e com chave errada (`XF-04`);
   - visibilidade draft vs published e `availableSeats` (`XF-05`);
   - ordem de erros `422 -> 404 -> 409 -> 202`;
   - consulta de ingressos comprados pela API e pela vitrine + `404 ticket_not_found`;
   - rajada concorrente HTTP: 2 rodadas de 30 requisições simultâneas `POST /api/partner/events/:id/purchases` em eventos de lotação 5 -> exatamente 5 `202` e 25 `409` (`XF-06`).
4. Rodar `./scripts/gates.sh` e confirmar tudo verde.
