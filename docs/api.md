# Documentação da API — Origem Marketplace

Backend REST do Origem (Avaliação 2). Este guia resume as convenções e lista todas as rotas; o
contrato detalhado de cada uma (corpo, schemas, códigos de erro) está na **especificação OpenAPI
3.0.3**, servida pelo próprio backend.

| Recurso | Endereço |
|---|---|
| Swagger UI (interativo) | `GET /api/v1/docs` |
| Especificação OpenAPI (JSON) | `GET /api/v1/docs/openapi.json` |
| Código da especificação | [`backend/src/docs/openapi.spec.ts`](../backend/src/docs/openapi.spec.ts) e [`openapi.paths.complementares.ts`](../backend/src/docs/openapi.paths.complementares.ts) |

A especificação documenta **72 operações em 64 caminhos**, que são todas as rotas registradas no
backend. O teste [`backend/tests/docs/openapi-cobertura.test.ts`](../backend/tests/docs/openapi-cobertura.test.ts)
lê as rotas do código-fonte e falha se alguma ficar sem documentação ou se a especificação
descrever uma rota que não existe. Ele também falha se um `$ref` não resolver ou se uma tag usada
não estiver declarada.

## 1. URL base

| Ambiente | URL base |
|---|---|
| Local | `http://localhost:3001/api/v1` (porta definida por `PORT`, padrão 3001) |
| Produção | _URL do deploy final, a preencher pela equipe_ |

Duas rotas também respondem fora do prefixo versionado, para compatibilidade com o plano de
testes: `GET /api/catalogo` e `GET /api/artesaos/{id}/portfolio`.

Para subir localmente: `cd backend && npm install && npx prisma migrate deploy && npm run dev`,
com o `.env` preenchido a partir de [`backend/.env.example`](../backend/.env.example).

## 2. Convenções

**Formato.** JSON (`Content-Type: application/json`). O limite padrão de corpo é 100 KB. Três
grupos de rotas aceitam até ~33,4 MiB, porque recebem fotos em base64: `/atelies/{atelieId}/pecas`,
`/disputas` e `/artesaos/me/imagens`.

**Listas.** As listas de recursos do usuário voltam em `{ "dados": [...] }`. As listas públicas
paginadas (`/produtos`, `/catalogo`, `/artesaos`) usam `page` e `limit` e trazem `meta` com os
totais.

**Erros.** Todo erro tem o formato:

```json
{ "erro": "Mensagem legível", "codigo": "CODIGO_OPCIONAL" }
```

| Status | Quando |
|---|---|
| 400 | Falha de validação (`"Dados inválidos: ..."`), parâmetro inválido ou JSON malformado nas rotas de corpo ampliado |
| 401 | Sem credenciais, token inválido ou expirado, sessão revogada |
| 403 | Sem permissão: papel insuficiente, sem vínculo com o ateliê, recurso de outro usuário ou origem fora do CORS |
| 404 | Recurso inexistente ou rota desconhecida |
| 409 | Conflito de estado: duplicidade, idempotência, concorrência, transição inválida |
| 413 | Corpo acima do limite (rotas de corpo ampliado) |
| 422 | Regra de negócio violada (prazo expirado, limite atingido, dados de domínio inválidos) |
| 428 | Pré-condição não cumprida (guia de embalagem frágil não aceito) |
| 429 | Login bloqueado temporariamente (`LOGIN_BLOQUEADO`) |
| 502 / 503 | Provedor externo falhou ou não está configurado; autenticação ou banco indisponíveis |

Algumas rotas validam pelo Zod direto e respondem **400 sem `codigo`**. Outras usam códigos de
domínio com **422** (ex.: `ATELIE_DADOS_INVALIDOS`, `PECA_DADOS_INVALIDOS`,
`ENDERECO_DADOS_INVALIDOS`, `RESERVA_DADOS_INVALIDOS`). O código e o status de cada rota estão
no Swagger.

**Idempotência.** `POST /estoque/reservas` e `POST /pedidos/checkout` aceitam o cabeçalho
`Idempotency-Key` (ou o campo `idempotencyKey` no corpo). Repetir a mesma chave com o mesmo
corpo devolve o resultado original com **200**. Repetir a chave com outro corpo devolve **409**.
Sem chave, o servidor gera uma aleatória, então não há proteção contra repetição.

## 3. Autenticação e permissões

- `POST /auth/register` e `POST /auth/login` emitem um JWT HS256 no cookie **`origem_session`**
  (HttpOnly, SameSite=Lax, 7 dias). O mesmo token pode ser enviado em `Authorization: Bearer <token>`.
- Depois de 5 falhas de login para o mesmo e-mail, o login fica bloqueado por 15 minutos (**429**).
- `POST /auth/forgot-password` sempre responde 200, exista a conta ou não, para não revelar
  e-mails cadastrados. O token de redefinição vale 30 minutos e encerra todas as sessões ao ser usado.
- Se o provedor de autenticação ou o banco falhar, as rotas protegidas respondem
  **503 `AUTENTICACAO_INDISPONIVEL`**. Elas nunca liberam acesso nesse caso.

**Papéis no ateliê.** As rotas `/atelies/{atelieId}/...` e `/repasses/atelies/{atelieId}` checam o
vínculo do usuário com aquele ateliê:

| Permissão | Titular | Curador (ateliê ATIVO) | Curador (ateliê SUSPENSO) | Usada em |
|---|---|---|---|---|
| `EDITAR_DADOS_ATELIE` | sim | não | não | `GET`/`PATCH /atelies/{id}/dados` |
| `ALTERAR_CHAVE_PIX` | sim | não | não | `PATCH /atelies/{id}/chave-pix` |
| `CONSULTAR_DADOS_FINANCEIROS` | sim | não | não | `GET /atelies/{id}/financeiro`, `GET /repasses/atelies/{id}` |
| `GERENCIAR_CURADORES` | sim | não | não | `/atelies/{id}/curadores` |
| `GERENCIAR_CATALOGO` | sim | sim | não | `/atelies/{id}/pecas` |
| `GERENCIAR_ETIQUETAS` | sim | sim | não | `/atelies/{id}/subpedidos` |

Uma negação responde **403** com `ACESSO_ATELIE_NEGADO`, ou `ACESSO_FINANCEIRO_BLOQUEADO` nas
operações financeiras, e fica registrada na auditoria de segurança. Um ateliê inexistente também
responde 403, para não revelar quais ateliês existem.

**ADMIN.** As rotas administrativas consultam o papel `ADMIN` no banco: listagem de usuários,
confirmação de retorno de devolução, liquidação diária de repasses e arbitragem e listagem
geral de disputas.

## 4. Índice de rotas

Legenda de acesso: **Público**; **Autenticado**; **Titular**/**Curador** do ateliê (ver
tabela acima); **Dono** (só o próprio recurso); **ADMIN**. Todas as rotas abaixo ficam sob `/api/v1`.

### Infraestrutura e autenticação

| Método e rota | Acesso | HU | Descrição |
|---|---|---|---|
| `GET /health` | Público | — | Health check |
| `GET /docs`, `GET /docs/openapi.json` | Público | — | Swagger UI e especificação |
| `POST /auth/register` | Público | HU-01 | Cadastro com sessão |
| `POST /auth/login` | Público | HU-01 | Login (bloqueio após 5 falhas) |
| `GET /auth/me` | Autenticado | HU-01 | Usuário da sessão |
| `POST /auth/logout` | Público | HU-01 | Remove o cookie de sessão |
| `PATCH /auth/profile` | Autenticado | — | Altera o nome |
| `GET /auth/users` | ADMIN | — | Lista usuários |
| `POST /auth/forgot-password` | Público | HU-02 | Solicita recuperação (resposta neutra) |
| `POST /auth/reset-password` | Público | HU-02 | Redefine a senha com token |
| `GET /auth/sandbox/recuperacao-ultimo-link` | Público (fora de produção) | HU-02 | Mostra o último e-mail simulado |

### Vitrine pública

| Método e rota | Acesso | HU | Descrição |
|---|---|---|---|
| `GET /produtos` | Público | — | Produtos paginados com cache (`X-Cache: HIT/MISS`) |
| `GET /produtos/{id}` | Público | — | Detalhe do produto |
| `GET /produtos/{id}/recomendacoes` | Público | HU-24 | Peças afins (IA BentoML ou fallback) |
| `GET /catalogo` | Público | HU-07 | Busca FTS com filtros múltiplos `polo` e `tipologia` |
| `GET /artesaos` | Público | — | Lista de artesãos |
| `GET /artesaos/{id}` | Público | HU-08 | Página pública do artesão |
| `GET /artesaos/{id}/portfolio` | Público | HU-08 | Portfólio com SEO/Open Graph |

### Artesão e ateliê

| Método e rota | Acesso | HU | Descrição |
|---|---|---|---|
| `POST /artesaos/habilitacao` | Autenticado | HU-03 | Habilita o usuário como artesão (biografia e chave Pix) |
| `GET /artesaos/me/imagens` | Artesão | HU-08 | Foto e capa do perfil público |
| `PUT /artesaos/me/imagens/{tipo}` | Artesão | HU-08 | Envia foto ou capa (JPEG/PNG até 5 MB → WebP) |
| `DELETE /artesaos/me/imagens/{tipo}` | Artesão | HU-08 | Remove foto ou capa |
| `POST /atelies` | Artesão | HU-04 | Cadastra o ateliê (um por artesão; endereço em PE) |
| `GET /atelies/meus-vinculos` | Autenticado | HU-03 | Ateliês do usuário e permissões em cada um |
| `GET /atelies/{atelieId}/dados` | Titular | HU-04 | Dados e endereço de expedição |
| `PATCH /atelies/{atelieId}/dados` | Titular | HU-04 | Atualiza dados (substituição completa) |
| `GET /atelies/{atelieId}/financeiro` | Titular | HU-03 | Chave Pix mascarada |
| `PATCH /atelies/{atelieId}/chave-pix` | Titular | HU-03 | Troca a chave Pix (criptografada AES-256-GCM) |
| `GET /atelies/{atelieId}/curadores` | Titular | HU-03 | Lista curadores |
| `POST /atelies/{atelieId}/curadores` | Titular | HU-03 | Vincula curador por e-mail |
| `DELETE /atelies/{atelieId}/curadores/{curadorUsuarioId}` | Titular | HU-03 | Remove curador |
| `GET /atelies/{atelieId}/pecas` | Titular/Curador | HU-05 | Peças do ateliê em qualquer status |
| `POST /atelies/{atelieId}/pecas` | Titular/Curador | HU-05 | Cadastra peça com 2 a 5 fotos |
| `PATCH /atelies/{atelieId}/pecas/{pecaId}` | Titular/Curador | HU-05 | Edita peça e fotos |
| `PATCH /atelies/{atelieId}/pecas/{pecaId}/estoque` | Titular/Curador | HU-05 | Ajusta estoque (absoluto ou delta) |

### Compra

| Método e rota | Acesso | HU | Descrição |
|---|---|---|---|
| `GET /enderecos` | Autenticado | HU-11 | Endereços do comprador |
| `POST /enderecos` | Autenticado | HU-11 | Cria endereço (máximo 5) |
| `PATCH /enderecos/{enderecoId}` | Dono | HU-11 | Atualiza endereço |
| `PATCH /enderecos/{enderecoId}/principal` | Dono | HU-11 | Define o endereço principal |
| `DELETE /enderecos/{enderecoId}` | Dono | HU-11 | Remove endereço |
| `POST /estoque/reservas` | Autenticado | HU-06/HU-09 | Reserva peças por 15 min (lock pessimista, idempotente) |
| `GET /estoque/reservas/minhas` | Autenticado | HU-06 | Reservas recentes, com o relógio do servidor |
| `POST /estoque/reservas/{grupoId}/cancelar` | Dono | HU-06 | Cancela o grupo e devolve o estoque |
| `DELETE /estoque/reservas/{grupoId}` | Dono | HU-06 | Mesmo efeito do cancelamento acima |
| `POST /estoque/reservas/itens/{reservaId}/cancelar` | Dono | HU-06 | Cancela um único item |
| `POST /estoque/reservas/{grupoId}/confirmar` | Dono | HU-06 | Confirma o grupo de reservas |
| `POST /pedidos/cotar-frete` | Dono da reserva | HU-10 | Frete por ateliê de origem |
| `POST /pedidos/checkout` | Dono da reserva | HU-10 | Cria pedido e cobrança (Pix ou cartão tokenizado) |
| `GET /pedidos/meus` | Autenticado | HU-10 | Últimos 25 pedidos |
| `GET /pedidos/{pedidoId}` | Dono | HU-10 | Detalhe por UUID ou código `OR-...` |
| `POST /pagamentos/webhook/{gateway}` | Assinatura do gateway | HU-10 | Webhook com HMAC/Basic e deduplicação |
| `POST /pagamentos/sandbox/simular-webhook` | Dono (`local_sandbox` ativo) | HU-10 | Simula aprovação ou recusa no `local_sandbox` |
| `GET /notificacoes/minhas` | Autenticado | HU-17 | Log das notificações enviadas ao usuário |

### Pós-venda

| Método e rota | Acesso | HU | Descrição |
|---|---|---|---|
| `GET /atelies/{atelieId}/subpedidos` | Titular/Curador | HU-12 | Subpedidos do ateliê |
| `POST /atelies/{atelieId}/subpedidos/{subpedidoId}/guia-fragil/aceite` | Titular/Curador | HU-12 | Aceita o guia de embalagem frágil |
| `POST`/`GET /atelies/{atelieId}/subpedidos/{subpedidoId}/etiqueta` | Titular/Curador | HU-12 | Emite ou obtém a etiqueta (428 se frágil sem guia) |
| `GET /devolucoes/meus-subpedidos` | Autenticado | HU-16 | Elegibilidade ao arrependimento (7 dias) |
| `GET /devolucoes/subpedidos/{subpedidoId}` | Dono ou ADMIN | HU-16 | Situação da devolução |
| `POST /devolucoes/subpedidos/{subpedidoId}/solicitar` | Dono | HU-16 | Solicita devolução com postagem reversa gratuita |
| `POST /devolucoes/subpedidos/{subpedidoId}/confirmar-retorno` | ADMIN | HU-16 | Confirma o retorno e estorna o comprador |
| `GET /repasses/atelies/{atelieId}` | Titular | HU-14 | Extrato de repasses |
| `POST /repasses/subpedidos/{subpedidoId}/entrega` | Autenticado | HU-14 | Confirma a entrega e inicia a custódia D+7 |
| `POST /repasses/subpedidos/{subpedidoId}/congelar` | Autenticado | HU-14 | Congela o repasse por disputa |
| `POST /repasses/liquidar-diario` | ADMIN | HU-14 | Liquidação diária dos repasses elegíveis |
| `GET /disputas/subpedidos-elegiveis` | Autenticado | HU-15 | Subpedidos dentro da janela de 48h |
| `GET /disputas` | Autenticado | HU-15 | Disputas do comprador |
| `POST /disputas` | Dono do subpedido | HU-15 | Registra avaria com 3 a 8 fotos |
| `GET /disputas/{disputaId}` | Dono ou ADMIN | HU-15 | Detalhe da disputa |
| `GET /disputas/admin/todas` | ADMIN | HU-15 | Todas as disputas, com filtro por `status` |
| `POST /disputas/{disputaId}/arbitragem` | ADMIN | HU-15 | Arbitragem com laudo |

A coluna HU segue os comentários do código (`routes/index.ts` e arquivos de rota) e os títulos do
[backlog priorizado](../references/backlog-priorizado-origem.md). Para HU-03, HU-04 e HU-05 a
atribuição vem do título da HU no backlog, porque essas rotas não trazem o número em comentário.

## 5. Integrações externas: o que é real e o que é simulado

Cada integração é escolhida por variável de ambiente. Os modos `local_sandbox` e `stub_local`
são simulações acadêmicas e **o backend se recusa a iniciar com eles em produção**, com uma
exceção: no deploy de demonstração, `SIMULACOES_ACADEMICAS_EM_PRODUCAO=true` libera o frete
`stub_local` e o pagamento `local_sandbox` (inclusive `POST /pagamentos/sandbox/simular-webhook`).
Nesse caso o backend exige um `PAYMENT_LOCAL_SANDBOX_WEBHOOK_SECRET` próprio e registra um aviso
na inicialização. Nada é cobrado, e as transações do `local_sandbox` ficam em memória: um pedido
Pix pendente perde a cobrança se o servidor reiniciar. Os outros modos simulados continuam
bloqueados em produção. No frontend, o cartão de teste exige
`NEXT_PUBLIC_PAYMENT_SANDBOX_MODE=local_sandbox`.

| Integração | Variável | Modos | Situação |
|---|---|---|---|
| Banco de dados | `DATABASE_URL` | PostgreSQL (Supabase) via Prisma | Real |
| Cache | `REDIS_*` | Redis, com fallback em memória | Real (`X-Cache-Store: redis` ou `memory`) |
| Fila de notificações | `REDIS_*`, `NOTIFICATION_*` | BullMQ + worker | Real |
| E-mail | `EMAIL_PROVIDER` | `smtp`, `http_webhook`, `local_sandbox`, `disabled` | Real com SMTP ou webhook; `local_sandbox` não envia nada |
| WhatsApp | `WHATSAPP_PROVIDER` | `meta_cloud`, `http_webhook`, `disabled` | Real quando configurado |
| Fotos | `FOTOS_STORAGE_DRIVER` | `supabase`, `local` | Real (Supabase Storage ou disco local) |
| Recomendação | serviço `ia-recomendador` | BentoML, com fallback acadêmico | Real quando o serviço está no ar; senão `origem: "fallback_academico"` |
| Pagamento | `PAYMENT_GATEWAY` | `pagarme_v5`, `mercado_pago`, `http_sandbox`, `local_sandbox`, `disabled` | Adaptadores reais para Pagar.me e Mercado Pago (Pagar.me aponta para o sandbox por padrão); `local_sandbox` guarda as transações só em memória |
| Frete | `FRETE_PROVIDER` | `http_webhook`, `stub_local`, `disabled` | Sem integração direta com Correios; `stub_local` calcula valores determinísticos. Sem configuração, a cotação responde 503 |
| Logística reversa e estorno de devolução | `DEVOLUCAO_LOGISTICA_PROVIDER`, `DEVOLUCAO_ESTORNO_PROVIDER` | `http_webhook`, `local_sandbox`, `disabled` | Fora de produção o padrão é `local_sandbox` (códigos fictícios `COR-REV-...` e `EST-CDC-...`) |
| Transferência Pix (repasses) | — | sempre stub | **Simulada**: gera um identificador end-to-end no formato BACEN sem movimentar dinheiro, inclusive em produção |
| Estorno de disputa | — | sempre simulado | **Simulado**: referência aleatória `EST-SEG-...`, sem chamada ao gateway |
| Validação de chave Pix | — | só formato | Não há consulta ao DICT/BACEN (`verificacaoDict: NAO_VERIFICADA_LOCALMENTE`) |
| Etiqueta de envio | — | código interno | Sem integração com transportadora |

## 6. Limitações conhecidas

Comportamentos atuais do backend, verificados no código, que a documentação descreve sem
corrigir:

1. **JSON malformado ou corpo acima de 100 KB respondem 500** nas rotas com o parser padrão
   (verificado em `POST /auth/login`). O esperado seria 400 ou 413; as rotas de corpo ampliado já
   respondem corretamente.
2. **`POST /repasses/subpedidos/{id}/entrega` e `/congelar` exigem apenas login**, sem verificar
   papel nem vínculo com o subpedido. As respostas dessas duas rotas incluem o snapshot
   criptografado da chave Pix.
3. **`GET .../etiqueta` usa o mesmo handler do `POST`**: se a etiqueta ainda não existe, a
   consulta a emite e grava.
4. `POST /devolucoes/.../solicitar` e `.../confirmar-retorno` chamam o provedor externo antes de
   gravar a mudança no banco. Em chamadas concorrentes, só uma é gravada, mas o provedor pode
   receber as duas.
5. A liquidação diária de repasses e a arbitragem de disputas não usam trava nem atualização
   condicional. Execuções simultâneas podem processar o mesmo registro.
6. `PATCH /atelies/{id}/dados` e `PATCH /atelies/{id}/pecas/{pecaId}` exigem o objeto completo,
   apesar do verbo PATCH.
7. O titular de um ateliê `SUSPENSO` mantém todas as permissões, inclusive de catálogo. O código
   não define se isso é intencional.
8. Não há limitação de taxa de requisições, exceto o bloqueio de login.

## 7. Documento anterior

[`05-desenvolvimento-web/contratos-api.md`](05-desenvolvimento-web/contratos-api.md) descreve a
Fake API da Avaliação 1 e foi mantido como registro histórico. Para o backend atual, vale este
guia e o Swagger.
