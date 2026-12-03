# Roteiro do Screencast — Projeto Origem (Fluxo Full Stack Completo)

Duração estimada: **6 a 7 minutos** · Gravação em **1080p**, zoom **110–125%**, janela anônima com DevTools (aba **Network** aberta nos trechos de cache, API e webhooks).

## Pré-requisitos antes de gravar

1. Migrations aplicadas no banco (`npm run prisma:deploy` em `backend/`).
2. Massa acadêmica de demonstração populada (`npm run seed:academico` em `backend/` — garante 2 ateliês distintos em Caruaru e Tracunhaém, 6 peças reais com fotos e o comprador demo `comprador.demo@origem.local` / `OrigemDemo@2026`).
3. Para demonstrar os fluxos sandbox de checkout, frete e recuperação de senha localmente/homologação, manter no `backend/.env`:
   `PAYMENT_GATEWAY=local_sandbox`, `FRETE_PROVIDER=stub_local`, `EMAIL_PROVIDER=local_sandbox` e `IA_RECOMENDADOR_URL=http://localhost:3002`.
4. (Opcional para recomendação IA ao vivo) Subir o BentoML em `ia-recomendador/`: `bentoml serve service:Recomendador --port 3002`. Se offline, o backend mostra explicitamente o badge **“Recomendação assistida (fallback acadêmico)”**.
5. (Opcional para fila BullMQ ao vivo) Subir Redis + `npm run worker:dev` em `backend/`.

---

## Sequência do Vídeo (15 pontos)

### 1. Frontend publicado (~20 s)
- Abrir **https://origem-five.vercel.app** mostrando a vitrine, identidade visual e navegação responsiva.

### 2. Backend, Health Check e Documentação OpenAPI (~25 s)
- Abrir `/api/v1/health` (HTTP 200 com `servico: "origem-backend"` e `uptime`).
- Abrir `/api/v1/docs` mostrando o **Swagger UI / OpenAPI 3.0** com autenticação, schemas e endpoints documentados.

### 3. Autenticação (~30 s)
- Acessar `/entrar`, realizar cadastro de comprador ou login com `comprador.demo@origem.local` (`OrigemDemo@2026`).
- Mostrar no DevTools o cookie `HttpOnly` `origem_session` e resposta 200 de `GET /api/v1/auth/me`.

### 4. Recuperação de senha sandbox (~40 s)
- Em `/entrar`, clicar em **“Esqueci minha senha”** (`/recuperar-senha`).
- Informar o e-mail cadastrado → exibir mensagem genérica anti-enumeração + caixa **“Link simulado (Sandbox Acadêmico — Sem envio real)”**.
- Clicar em **“Abrir tela de redefinição”** (`/redefinir-senha?token=...`), definir nova senha forte e confirmar que o login funciona com a nova senha (e que reutilizar o mesmo token falha).

### 5. Catálogo e busca textual FTS (~30 s)
- Na Home/Vitrine, pesquisar pelo termo `barro` (`GET /api/v1/catalogo?q=barro`) e filtrar por polo (`Caruaru` / `Tracunhaém`), mostrando resultados ranqueados pelo PostgreSQL FTS.

### 6. Recomendação contextual (~35 s)
- Abrir uma peça em `/produtos/:id`.
- Rolar até **“Você também pode gostar”**, mostrar a requisição `GET /api/v1/produtos/:id/recomendacoes`, o selo de origem (**IA Recomendadora (BentoML)** ou **Recomendação assistida (fallback acadêmico)**) e os motivos (`Mesma técnica`, `Mesmo polo cultural`, etc.).

### 7. Demonstração de Cache `X-Cache: MISS / HIT` (~30 s)
- Na aba Network do DevTools, recarregar `GET /api/v1/produtos` ou `GET /api/v1/catalogo?q=barro`:
  - 1ª chamada: mostrar header **`X-Cache: MISS`** e `X-Cache-Store`.
  - 2ª chamada: mostrar header **`X-Cache: HIT`** com tempo reduzido.

### 8. Dois ateliês distintos (~20 s)
- Selecionar 1 peça do **Ateliê Barro Vivo · Alto do Moura (Caruaru — CEP 55040-000)** e 1 peça da **Oficina Cerâmica de Tracunhaém (Tracunhaém — CEP 55805-000)**.

### 9. Carrinho e reserva transacional de 15 min (~30 s)
- Abrir `/carrinho` e clicar em **“Finalizar compra”**.
- Mostrar a reserva concorrente ativa em `/checkout` com cronômetro sincronizado pelo servidor (`POST /api/v1/estoque/reservas`).

### 10. Livro de Endereços (HU-11) (~30 s)
- Mostrar os endereços salvos em `/conta` (endereço principal + alternativo) e os cartões selecionáveis em `/checkout`.

### 11. Frete simulado multi-origem e recálculo (~30 s)
- Com o endereço principal de **Recife/PE** selecionado, mostrar o detalhamento de frete por ateliê (`Caruaru` + `Tracunhaém`).
- Trocar para o endereço de **São Paulo/SP** antes de pagar e mostrar o recálculo imediato por origem e atualização do total consolidado (`POST /api/v1/pedidos/cotar-frete`).

### 12. Checkout sandbox e webhook local (~40 s)
- Gerar cobrança **Pix** (ou pagar com **Cartão Sandbox** `4111 1111 1111 1111`).
- No painel Pix sandbox, clicar em **“Aprovar pagamento (webhook simulado)”** e opcionalmente em **“Reenviar último webhook”** para demonstrar deduplicação idempotente.

### 13. Divisão em subpedidos por ateliê (~30 s)
- Na tela `/pedido/:codigo`, mostrar pedido `APROVADO` com indicador de subpedidos gerados por ateliê.
- (Opcional) Entrar como artesão (`mestre.caruaru.demo@origem.local`) em `/painel` para exibir apenas o subpedido do seu ateliê.

### 14. Processamento assíncrono (~30 s)
- Mostrar no terminal do `worker.ts` (quando Redis ativo) ou via `GET /api/v1/notificacoes/minhas` o evento transacional (`outbox_eventos_notificacao` / `logs_notificacoes`) enfileirado e processado em segundo plano (sem bloquear a resposta do checkout).

### 15. Dados persistidos no Supabase (~30 s)
- Abrir o painel do **Supabase** (Table Editor) e exibir os registros recém-gravados nas tabelas: `usuarios`, `enderecos`, `reservas`, `pedidos`, `pagamentos`, `subpedidos` (2 linhas para o mesmo `pedido_id`) e `logs_notificacoes`.
