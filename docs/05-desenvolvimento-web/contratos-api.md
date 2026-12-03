# Contratos da API — Origem Marketplace (`origem-backend`)

A especificação interativa **OpenAPI 3.0.3 (Swagger UI)** é servida diretamente pelo backend em:

- **Swagger UI:** `/api/v1/docs` (ex.: `http://localhost:3001/api/v1/docs` ou `https://origem-five.vercel.app/api/v1/docs`)
- **Especificação JSON:** `/api/v1/docs/openapi.json`
- **Código-fonte da especificação:** `backend/src/docs/openapi.spec.ts`

> **Nota de legado:** A antiga Fake API da Render (`https://origem-bnhv.onrender.com/api/v1`, branch `fake-api`) não é mais usada pelo frontend atual e foi substituída pelo `origem-backend` (Express + Prisma + PostgreSQL/Supabase).

## Autenticação

- **Cookie HttpOnly (`origem_session`):** emitido em `POST /api/v1/auth/register` e `POST /api/v1/auth/login` (`SameSite=Lax`, primeira parte via rewrite `/api/v1/*` do Next.js).
- **Bearer JWT (`Authorization: Bearer <token>`):** aceito alternativamente por clientes HTTP / Swagger / testes.

## Resumo dos Módulos Documentados no OpenAPI

| Módulo | Rotas principais | Observações |
|---|---|---|
| Saúde | `GET /health` | Status, nome do serviço e `uptime` |
| Autenticação (HU-01) | `POST /auth/register`, `POST /auth/login`, `GET /auth/me`, `POST /auth/logout` | Hash bcrypt, lockout 429 após 5 falhas |
| Recuperação de Senha (HU-02) | `POST /auth/forgot-password`, `POST /auth/reset-password`, `GET /auth/sandbox/recuperacao-ultimo-link` | Anti-enumeração, token 30 min SHA-256, rota sandbox bloqueada em produção |
| Catálogo FTS (HU-07) | `GET /catalogo?q=...&polo=...&tipologia=...` | PostgreSQL FTS + `ts_rank`, fallback dinâmico seguro e cache `X-Cache` |
| Produtos e Recomendações (HU-24) | `GET /produtos`, `GET /produtos/:id`, `GET /produtos/:id/recomendacoes` | Cache `X-Cache: HIT/MISS` + integração HTTP com `ia-recomendador` e fallback explícito |
| Livro de Endereços (HU-11) | `GET/POST /enderecos`, `PATCH/DELETE /enderecos/:id`, `PATCH /enderecos/:id/principal` | Limite 5 endereços, endereço padrão, isolamento por titular |
| Reservas e Estoque (HU-06 / HU-09) | `POST/GET /estoque/reservas`, `DELETE /estoque/reservas/grupo/:grupoId` | Lock pessimista + TTL de 15 minutos |
| Checkout e Pedidos (HU-10) | `POST /pedidos/cotar-frete`, `POST /pedidos/checkout`, `GET /pedidos/meus`, `GET /pedidos/:pedidoId` | Frete multi-origem, `Idempotency-Key`, Pix e Cartão tokenizado |
| Pagamentos Sandbox (HU-10) | `POST /pagamentos/webhook/:gateway`, `POST /pagamentos/sandbox/simular-webhook` | Validação HMAC-SHA256 e deduplicação |
| Subpedidos (HU-12) | `GET /atelies/:atelieId/subpedidos`, `POST .../aceitar-guia-fragil`, `POST .../emitir-etiqueta` | Desmembramento por ateliê e trava HTTP 428 para peça frágil |
| Notificações (HU-17) | `GET /notificacoes/minhas` | Histórico auditado da fila assíncrona BullMQ / Outbox |
