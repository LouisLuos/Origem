# Origem — Backend

API REST do marketplace Origem, escrita em **Node.js + TypeScript (Express 5)**. O banco é
**PostgreSQL** (Supabase) acessado pelo **Prisma 7**. A fila e o cache usam **Redis/BullMQ**.

- Documentação da API: [`../docs/api.md`](../docs/api.md) e Swagger em `/api/v1/docs`
- Esquema do banco: [`prisma/schema.prisma`](prisma/schema.prisma)
- Migrations: [`prisma/migrations/`](prisma/migrations/)
- Dados de demonstração: [`prisma/seed.ts`](prisma/seed.ts)

## 1. Pré-requisitos

- Node.js 20 ou superior
- Um banco PostgreSQL. O projeto usa o **Supabase**, mas qualquer PostgreSQL recente funciona.
- Redis (opcional). Sem ele, o cache usa memória e o worker de notificações sobe em modo degradado.

## 2. Configuração do banco de dados

### 2.1 Criar o banco

1. Crie um projeto no [Supabase](https://supabase.com).
2. Em **Connect**, copie duas connection strings:
   - **Transaction pooler** (porta 6543), que vai em `DATABASE_URL` e é usada pela aplicação;
   - **Session pooler** (porta 5432), que vai em `DIRECT_URL` e é usada pelas migrations.

Com um PostgreSQL local, use a mesma URL nas duas variáveis.

### 2.2 Configurar o `.env`

```bash
cd backend
cp .env.example .env
```

Preencha no mínimo:

| Variável | Para quê |
|---|---|
| `DATABASE_URL` | Conexão da aplicação |
| `DIRECT_URL` | Conexão das migrations (o [`prisma.config.ts`](prisma.config.ts) usa esta, se existir) |
| `JWT_SECRET` | Assinatura das sessões. Em produção, 32 ou mais caracteres |
| `PIX_ENCRYPTION_KEY` | Criptografia AES-256 da chave Pix: `openssl rand -hex 32` |

O backend valida todas as variáveis na inicialização e para com uma mensagem clara se alguma
estiver inválida. As demais estão comentadas no [`.env.example`](.env.example).

### 2.3 Instalar e aplicar as migrations

```bash
npm install
npm run prisma:generate  # gera o Prisma Client em src/generated/prisma
npm run prisma:deploy    # aplica todas as migrations pendentes (prisma migrate deploy)
```

Para conferir se o banco está em dia:

```bash
npx prisma migrate status
```

> Um erro 500 com `The table ... does not exist` quase sempre indica migrations pendentes. Rode
> `npm run prisma:deploy` de novo.

As migrations ficam em `prisma/migrations/`, uma pasta por história de usuário:

| Migration | Conteúdo |
|---|---|
| `hu01_auth`, `uuid_auth_primary_keys` | Usuários, papéis e sessões |
| `seguranca_privilegios_rls` | Revoga o acesso dos papéis públicos do Supabase (`anon`/`authenticated`) e ativa RLS |
| `hu03_hu04_hu05_acervo`, `hu03_auditoria_seguranca`, `hu04_pe_address_and_atomic_integrity` | Artesãos, ateliês, curadores, peças, fotos e auditoria |
| `hu06_reservas_estoque` | Reservas de estoque com TTL |
| `hu17_logs_notificacoes` | Log das notificações |
| `hu08_perfil_artesao` | Perfil público do artesão |
| `hu10_pedidos_pagamentos_outbox` | Pedidos, pagamentos, webhooks e outbox |
| `hu11_livro_enderecos`, `hu11_endereco_principal` | Endereços do comprador |
| `hu02_recuperacao_senha` | Tokens de recuperação de senha |
| `hu07_fts_gin_catalogo` | Busca textual (coluna `tsvector` e índice GIN) |
| `hu12_subpedidos_e_etiquetas` | Subpedidos e etiquetas |
| `hu15_disputas_avaria_sinistro` | Disputas de avaria |
| `hu14_repasses_pix_custodia` | Repasses Pix em custódia |
| `hu16_devolucao_arrependimento_cdc`, `hu16_congelamento_repasse` | Devolução por arrependimento |

Para criar uma migration nova durante o desenvolvimento: `npm run prisma:migrate`.

### 2.4 Popular com dados de demonstração (opcional)

```bash
npm run prisma:seed
```

O seed é idempotente e se recusa a rodar com `NODE_ENV=production`. Ele cria:

| Conta | E-mail | Senha |
|---|---|---|
| Artesão (Ateliê Barro Vivo do Alto do Moura, Caruaru) | `artesao.ceramica@origem.demo` | `Origem@2026` |
| Artesã (Ateliê Xilo & Cordel de Bezerros) | `artesao.xilo@origem.demo` | `Origem@2026` |
| Comprador, com endereço de entrega | `comprador@origem.demo` | `Origem@2026` |

Também cria as peças desses ateliês, com fotos e estoque.

O seed não cria administrador. Para dar o papel ADMIN a uma conta existente, rode no SQL Editor
do Supabase:

```sql
INSERT INTO usuarios_papeis (usuario_id, papel)
SELECT id, 'ADMIN' FROM usuarios WHERE email = 'seu-email@exemplo.com'
ON CONFLICT DO NOTHING;
```

### 2.5 Armazenamento das fotos

| `FOTOS_STORAGE_DRIVER` | Onde as fotos ficam |
|---|---|
| `local` | Em `backend/uploads/fotos-pecas/` (ou `FOTOS_STORAGE_LOCAL_DIR`), servidas pelo próprio backend. Bom para desenvolvimento |
| `supabase` | No Supabase Storage. Preencha `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` e rode `npm run storage:setup` uma vez para criar o bucket |

## 3. Executar

```bash
npm run dev          # API em http://localhost:3001/api/v1 (recarrega ao salvar)
npm run worker:dev   # worker de notificações (opcional; precisa de Redis)
```

Para conferir: `http://localhost:3001/api/v1/health` deve responder `{"status":"ok", ...}`, e
o Swagger fica em `http://localhost:3001/api/v1/docs`.

Para o checkout funcionar localmente, deixe no `.env` os provedores simulados que já vêm no
`.env.example`: `FRETE_PROVIDER=stub_local` e `PAYMENT_GATEWAY=local_sandbox`.

## 4. Testes

```bash
npm test               # suíte completa, sem banco real
npm run typecheck
npm run test:integration   # testes contra um PostgreSQL real (usa o DATABASE_URL do .env)
```

## 5. Deploy

O backend roda como um serviço web Node, por exemplo no Render:

| Configuração | Valor |
|---|---|
| Root directory | `backend` |
| Build command | `npm install && npm run build && npm run prisma:deploy` |
| Start command | `npm start` |

Em produção, defina `NODE_ENV=production` e todas as variáveis do `.env.example` que o ambiente
usa. Os provedores simulados (`stub_local`, `local_sandbox`) são recusados em produção, salvo no
deploy de demonstração com `SIMULACOES_ACADEMICAS_EM_PRODUCAO=true`. Os detalhes estão na seção
5 de [`docs/api.md`](../docs/api.md).
