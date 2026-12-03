# 🏺 Origem — Marketplace da Economia Criativa de Pernambuco

**Projeto Integrador IV · Análise e Desenvolvimento de Sistemas (2026.2)**
**CESAR School · Disciplinas Integradas do 4º Semestre**

---

## 📑 Sumário

- [Sobre o Projeto](#-sobre-o-projeto)
- [Arquitetura e Tecnologias](#️-arquitetura-e-tecnologias)
- [Checklist — Rubrica FCCPD](#-checklist--rubrica-fccpd-concorrência-mensageria-e-confiabilidade)
- [Como Executar](#️-como-executar)
- [Deploy](#-deploy)
- [Módulo de IA — Recomendador (AV1 prática)](#-módulo-de-ia--recomendador-av1-prática)
- [Estrutura da Documentação](#-estrutura-da-documentação-do-projeto)
- [Disciplinas Integradas](#-disciplinas-integradas)

---

## 📖 Sobre o Projeto

O **Origem** é uma aplicação web *full stack* criada para fortalecer a economia criativa e o artesanato tradicional do estado de Pernambuco.

Artesãos e mestres populares enfrentam, com frequência, três grandes desafios: **invisibilidade digital**, **dependência de intermediários comerciais** — que reduzem sua margem de renda — e **gestão precária** de catálogo, pedidos e estoque.

O **Origem** enfrenta esses problemas conectando essa produção autêntica diretamente a compradores de todo o país, valorizando três pilares:

- 📍 o **território de origem**;
- 🛠️ a **técnica tradicional** (cerâmica figurativa, renda renascença, xilogravura, marcenaria, entre outras);
- 👤 a **história de quem faz**.

---

## 🏗️ Arquitetura e Tecnologias

```
Navegador ──► Frontend (Next.js, Vercel) ──proxy /api──► Backend (Express, Render) ──► PostgreSQL (Supabase)
                                                              │
                                                              ├──► Redis: cache do catálogo + fila BullMQ ──► Worker de notificações (e-mail / WhatsApp)
                                                              ├──► Supabase Storage: fotos das peças e dos artesãos
                                                              └──► ia-recomendador (BentoML): recomendação de peças afins
```

| Camada | Tecnologias | Onde |
|---|---|---|
| Frontend | Next.js 16, React 19, TypeScript, Tailwind CSS | [`frontend/`](./frontend/README.md) |
| Backend (API REST) | Node.js 20+, Express 5, TypeScript, Zod, JWT em cookie HttpOnly | [`backend/`](./backend/README.md) |
| Banco de dados | PostgreSQL (Supabase), Prisma 7, migrations versionadas, busca textual (FTS + índice GIN) | [`backend/prisma/`](./backend/prisma/) |
| Cache | Redis, com fallback em memória (cabeçalho `X-Cache: HIT/MISS`) em `/produtos` e `/catalogo` | [`backend/src/cache/`](./backend/src/cache/) |
| Assíncrono | Outbox transacional + fila BullMQ + worker separado, com retentativas e backoff exponencial | [`backend/src/queues/`](./backend/src/queues/), [`backend/src/worker.ts`](./backend/src/worker.ts) |
| Recomendação (IA) | Python, BentoML, similaridade de cosseno + co-compra; o backend usa um fallback se o serviço estiver fora | [`ia-recomendador/`](./ia-recomendador/README.md) |
| Documentação da API | OpenAPI 3.0.3 / Swagger UI | [`docs/api.md`](./docs/api.md) e `/api/v1/docs` |

O backend separa rotas, controllers, services, repositories (contratos + implementação Prisma),
validators e integrações externas. Cada integração externa (pagamento, frete, e-mail, WhatsApp,
logística reversa) é escolhida por variável de ambiente e tem um modo simulado para a
demonstração acadêmica. A seção 5 de [`docs/api.md`](./docs/api.md) lista o que é real e o que é
simulado.

---

## ✅ Checklist — Rubrica FCCPD (Concorrência, Mensageria e Confiabilidade)

Implementação no backend Node.js + PostgreSQL (Supabase):

| # | Critério | Evidência |
|---|---|---|
| 1 | **Implementation of Concurrency Control** | Lock pessimista no banco: `SELECT ... FOR UPDATE` nas peças, em ordem de id para evitar deadlock, dentro de uma transação. Ver `lockPecasOrdenadas` em [`prismaReserva.repository.ts`](./backend/src/repositories/prismaReserva.repository.ts) |
| 2 | **Inventory Consistency Under Simultaneous Access** | Validação de todos os itens antes de debitar, decremento condicional (`quantidade_estoque >= q`), rollback integral em falha parcial e expiração das reservas após 15 minutos com devolução do estoque ([`reservaExpiracao.scheduler.ts`](./backend/src/services/reservaExpiracao.scheduler.ts)) |
| 3 | **Asynchronous Task Queue Setup** | Fila BullMQ sobre Redis ([`notification.queue.ts`](./backend/src/queues/notification.queue.ts)) consumida por um processo separado ([`worker.ts`](./backend/src/worker.ts), `npm run worker:start`) |
| 4 | **Decoupling and Message Integrity** | Outbox transacional: o evento é gravado na mesma transação do pagamento e publicado depois pelo relay ([`notificacaoOutbox.relay.ts`](./backend/src/services/notificacaoOutbox.relay.ts)). Até 3 tentativas com backoff exponencial, chave de idempotência por envio e log auditável de cada notificação (`GET /api/v1/notificacoes/minhas`) |
| 5 | **Evidence of System Reliability** | [`hu09-carrinho-reserva-concorrente.test.ts`](./backend/tests/hu09/hu09-carrinho-reserva-concorrente.test.ts): 50 compradores simultâneos por 1 peça resultam em 1 sucesso e 49 HTTP 409. Contra PostgreSQL real: [`hu06-estoque-concorrencia.test.ts`](./backend/tests/integracao/hu06-estoque-concorrencia.test.ts) (50 compradores por 1 unidade e 10 por um lote de 3, sem overselling) e [`hu17-notificacoes-bullmq.test.ts`](./backend/tests/integracao/hu17-notificacoes-bullmq.test.ts) (backoff 1s → 2s e recuperação na 3ª tentativa) |
| 6 | **Statement of Artificial Intelligence Usage** | [`IA.md`](./IA.md) |

## ▶️ Como Executar

### Ambiente publicado

| Serviço | URL |
|---|---|
| Frontend | https://origem-five.vercel.app |
| Backend (API) | https://origembackend.onrender.com/api/v1 |
| Documentação da API (Swagger) | https://origembackend.onrender.com/api/v1/docs |

> ⏳ O plano gratuito do Render hiberna o backend sem uso. A primeira requisição pode levar cerca
> de 1 minuto (cold start).

### Ambiente local (Node.js 20+)

**1. Backend** — sobe em `http://localhost:3001/api/v1`. A configuração completa do banco
(Supabase, migrations e seed) está em [`backend/README.md`](./backend/README.md):

```bash
cd backend
cp .env.example .env        # preencha DATABASE_URL, DIRECT_URL, JWT_SECRET e PIX_ENCRYPTION_KEY
npm install
npm run prisma:generate
npm run prisma:deploy       # aplica as migrations
npm run prisma:seed         # opcional: contas e peças de demonstração
npm run dev
```

**2. Frontend** — sobe em `http://localhost:5173`:

```bash
cd frontend
cp .env.example .env.local  # BACKEND_API_URL=http://localhost:3001/api/v1
npm install
npm run dev
```

**3. Recomendador de IA (opcional)** — instruções na seção abaixo. Sem ele, a recomendação usa o
fallback acadêmico do backend.

Mais detalhes em [`frontend/README.md`](./frontend/README.md). A documentação da API está em [`docs/api.md`](./docs/api.md) e no Swagger do backend (`/api/v1/docs`).

---

## 🚀 Deploy

| Parte | Plataforma | Configuração |
|---|---|---|
| Frontend | Vercel | Root directory `frontend`; variável `BACKEND_API_URL=https://origembackend.onrender.com/api/v1` |
| Backend | Render (web service) | Root directory `backend`; build `npm install && npm run build && npm run prisma:deploy`; start `npm start` |
| Banco e fotos | Supabase | PostgreSQL (`DATABASE_URL`/`DIRECT_URL`) e Storage (`npm run storage:setup`) |
| Worker de notificações | Processo separado | `npm run worker:start`, com as mesmas variáveis do backend e um Redis (`REDIS_URL`) |

As variáveis de ambiente estão documentadas em [`backend/.env.example`](./backend/.env.example) e
[`frontend/.env.example`](./frontend/.env.example), sem credenciais reais. O deploy de
demonstração usa frete e pagamento simulados (`SIMULACOES_ACADEMICAS_EM_PRODUCAO=true`): nenhum
valor é cobrado. Detalhes na seção 5 de [`docs/api.md`](./docs/api.md).

---

## 🤖 Módulo de IA — Recomendador (AV1 prática)

Mockup executável do módulo de IA especificado na AV1 de **Engenharia de Software e IA**: a
**HU-24 · Recomendação Contextual de Peças Afins**. Quando o comprador abre a página de uma
peça, o módulo devolve outras peças da **mesma técnica ou do mesmo polo**, ranqueadas por
**similaridade de cosseno** (técnica, polo, categoria, faixa de preço) somada a um reforço de
**co-compra** (peças que costumam sair no mesmo pedido).

- **Squad:** Grupo 7 — Eduardo Henrique, Cauã dos Santos, Luiz Henrique, Matheus Freitas, Pedro Vinicius, Vinicius Gabriel e Marcos Antônio.
- **Trilha:** A — Recomendação / ranqueamento, servido com **BentoML**
  (base: [lgallindo/recomendador-bentoml](https://github.com/lgallindo/recomendador-bentoml)).
- **Código:** pasta [`ia-recomendador/`](./ia-recomendador/) — algoritmo e arquivos explicados em
  [`ia-recomendador/README.md`](./ia-recomendador/README.md).
- **Dados:** catálogo **sintético** com 14 peças e 10 compras em
  [`ia-recomendador/dados/catalogo.json`](./ia-recomendador/dados/catalogo.json). Não há dados reais.

### Instalar e subir

Pré-requisito: **Python 3.11+** (testado com 3.13). Os comandos funcionam no Linux, no macOS e no Windows.

```bash
git clone https://github.com/LouisLuos/Origem.git
cd Origem/ia-recomendador

python -m venv .venv
# Windows (PowerShell):  .venv\Scripts\Activate.ps1
# Linux / macOS:         source .venv/bin/activate

pip install -r requirements.txt

python treino.py                                   # offline: grava o modelo origem-recomendador no store do BentoML
bentoml serve service:Recomendador --port 3002     # online: deixe este terminal aberto
```

O serviço fica pronto quando o log mostrar `Service Recomendador initialized`. A documentação
interativa (Swagger) fica em **http://localhost:3002**.

> A porta 3002 é a que o backend espera (`IA_RECOMENDADOR_URL`, padrão `http://localhost:3002`) e evita conflito com o backend, que usa a 3001.

### Requisitos da AV1 → endpoints

| RF / critério da AV1 | Onde está especificado | Endpoint / artefato do mockup |
|---|---|---|
| **HU-24** — sugerir peças afins à peça aberta na página de detalhes | [Backlog, ordem 24](./docs/01-requisitos-e-arquitetura/00-backlog-priorizado-consolidado.md) | `POST /recomendar` com `{"produto_id": "p01", "limite": 4}` |
| **HU-24 · Cenário 1:** mesma técnica ou mesmo polo, até 6 peças, sem a própria peça, sem peças esgotadas | [BDD da HU-24](./docs/01-requisitos-e-arquitetura/03-historias-de-usuario-e-bdd.md) | Regras aplicadas em `POST /recomendar` (`limite` padrão 4, máximo 6) |
| **HU-24 · Cenário 2:** peças compradas juntas aparecem com prioridade | [BDD da HU-24](./docs/01-requisitos-e-arquitetura/03-historias-de-usuario-e-bdd.md) | Campo `coocorrencia` e motivo `comprados_juntos` no ranking de `POST /recomendar` |
| **T-IA-01** — extrair e vetorizar features (técnica, polo, categoria, preço) | [Tarefas SMART](./docs/01-requisitos-e-arquitetura/04-tarefas-smart.md) | `python treino.py` → modelo `origem-recomendador` no store do BentoML |
| **T-IA-02** — similaridade de cosseno e endpoint top-4 | [Tarefas SMART](./docs/01-requisitos-e-arquitetura/04-tarefas-smart.md) | `POST /recomendar` (campo `similaridade` por item) |
| Apoio — conhecer os ids do catálogo sintético | — | `POST /catalogo` (sem corpo) |
| **T-IA-03** — carrossel no frontend | [Tarefas SMART](./docs/01-requisitos-e-arquitetura/04-tarefas-smart.md) | Fora do escopo do mockup (Unidade 2) |

### Casos de teste

Com o serviço rodando, abra **outro terminal** e rode os comandos abaixo. Há uma versão para
bash (Linux, macOS ou Git Bash no Windows) e outra para PowerShell.

#### CT-01 — Cenário 1: mesma técnica ou polo, sem a própria peça e sem esgotados

A peça `p01` é uma cerâmica do Alto do Moura. A `p03` também é, mas está com estoque 0.

```bash
curl -s -X POST http://localhost:3002/recomendar -H "Content-Type: application/json" -d '{"produto_id": "p01"}'
```

```powershell
(Invoke-RestMethod -Method Post -Uri http://localhost:3002/recomendar -ContentType 'application/json' -Body '{"produto_id": "p01"}').items | Format-Table rank, product_id, tecnica, polo, motivos
```

**Resultado esperado:** HTTP 200 com exatamente 4 itens, nesta ordem:

| rank | product_id | tecnica | polo | motivos |
|---|---|---|---|---|
| 1 | p02 | ceramica | Alto do Moura | mesma_tecnica, mesmo_polo, comprados_juntos |
| 2 | p04 | ceramica | Tracunhaém | mesma_tecnica, comprados_juntos |
| 3 | p06 | couro | Alto do Moura | mesmo_polo, comprados_juntos |
| 4 | p05 | ceramica | Tracunhaém | mesma_tecnica |

`p01` (a própria peça) e `p03` (esgotada) **não** aparecem. Todos os itens são de cerâmica ou do Alto do Moura.

#### CT-02 — Cenário 2: peças compradas juntas ganham prioridade

A xilogravura `p07` é mais parecida em conteúdo com a `p09` (outro quadro, mesma faixa de preço),
mas nas compras sintéticas sai muito mais vezes junto com o cordel `p08`.

```bash
curl -s -X POST http://localhost:3002/recomendar -H "Content-Type: application/json" -d '{"produto_id": "p07"}'
```

```powershell
(Invoke-RestMethod -Method Post -Uri http://localhost:3002/recomendar -ContentType 'application/json' -Body '{"produto_id": "p07"}').items | Format-Table rank, product_id, similaridade, coocorrencia, score
```

**Resultado esperado:** HTTP 200 com 3 itens, nesta ordem:

| rank | product_id | similaridade | coocorrencia | score |
|---|---|---|---|---|
| 1 | p08 | 0.8677 | 1.0 | 0.9206 |
| 2 | p09 | 1.0 | 0.3333 | 0.7333 |
| 3 | p10 | 0.3386 | 0.3333 | 0.3365 |

`p08` fica em 1º lugar mesmo com similaridade menor que a da `p09`, por causa da co-compra (motivo `comprados_juntos`).

#### CT-03 — Produto inexistente

```bash
curl -s -i -X POST http://localhost:3002/recomendar -H "Content-Type: application/json" -d '{"produto_id": "nao-existe"}'
```

```powershell
try { Invoke-RestMethod -Method Post -Uri http://localhost:3002/recomendar -ContentType 'application/json' -Body '{"produto_id": "nao-existe"}' } catch { $_.Exception.Response.StatusCode.value__; $_.ErrorDetails.Message }
```

**Resultado esperado:** HTTP **404** com o corpo `[{"error":"produto_inexistente: nao-existe"}]`.

#### Testes automatizados (opcional)

Os mesmos cenários estão cobertos com pytest, sem precisar subir o servidor:

```bash
cd ia-recomendador
python -m pytest -q        # esperado: 6 passed
```

---

## 📁 Estrutura da Documentação do Projeto

A documentação completa de Engenharia de Software foi modularizada e organizada na pasta [`/docs`](./docs/README.md):

| Área | Conteúdo | Link |
|---|---|---|
| 🏛️ Requisitos e Arquitetura | Análise de domínio, modelagem conceitual UML, histórias BDD, tarefas SMART, priorização e princípios SOLID | [`docs/01-requisitos-e-arquitetura`](./docs/01-requisitos-e-arquitetura/) |
| 🗄️ Banco de Dados | Esquema Prisma, migrations por história de usuário, seed e instruções de configuração | [`backend/README.md`](./backend/README.md) e [`backend/prisma`](./backend/prisma/) |
| ⚡ Computação Concorrente e Distribuída (FCCPD) | Controle de concorrência nas reservas (lock pessimista no PostgreSQL), outbox + fila BullMQ e testes de consistência — ver o [checklist FCCPD](#-checklist--rubrica-fccpd-concorrência-mensageria-e-confiabilidade) | [`docs/03-computacao-concorrente-distribuida`](./docs/03-computacao-concorrente-distribuida/01-concorrencia-e-mensageria.md) |
| 🤖 Engenharia de Software e IA | Formulação do problema de recomendação, features do BD, baseline simples e métricas. Mockup executável em BentoML em [`/ia-recomendador`](./ia-recomendador/README.md) | [`docs/04-engenharia-software-e-ia`](./docs/04-engenharia-software-e-ia/) |
| 🌐 Desenvolvimento Web | Frontend em [`/frontend`](./frontend/README.md), backend em [`/backend`](./backend/README.md) e documentação da API | [`docs/api.md`](./docs/api.md) e [`docs/05-desenvolvimento-web`](./docs/05-desenvolvimento-web/) |
| 🎯 Projeto Integrador IV | Checkpoints quinzenais, matriz de riscos e acompanhamento da squad | [`docs/06-projeto-integrador-iv`](./docs/06-projeto-integrador-iv/) |

---

## 📚 Disciplinas Integradas

1. **Requisitos, Projeto de Software e Validação (ADS020)** — *Profª. Hayanna Silva Oliveira*
2. **Desenvolvimento Web**
3. **Modelagem e Projeto de Banco de Dados**
4. **Fundamentos de Computação Concorrente, Paralela e Distribuída (FCCPD)**
5. **Engenharia de Software e IA (Eletiva)**
6. **Projeto 4 (Acompanhamento e Integração)**