# Arquitetura em Nuvem, Cenários de Uso, Orçamento e Plano de Migração — ORIGEM

Este documento apresenta a visão arquitetural consolidada do **Projeto ORIGEM**, diferenciando explicitamente a **infraestrutura acadêmica gratuita** (implementada no repositório via `compose.yaml` e `render.yaml`) dos **três cenários planejados de produção** (Baixo, Moderado e Alto uso), com orçamentos baseados em preços públicos oficiais do **Render** (referência verificada em dezembro/2026) e um plano faseado de implantação, evolução e rollback.

> **Aviso de escopo:** os cenários **Moderado** e **Alto** são planejamentos arquiteturais e orçamentários de referência; não estão implantados na nuvem. Apenas o perfil acadêmico gratuito está configurado em [`render.yaml`](../render.yaml).

---

## 1. Arquitetura Atual do ORIGEM (Acadêmica Local e Gratuita)

A arquitetura vigente na branch `David` organiza a aplicação em **4 containers Docker** independentes:

| Serviço | Stack | Porta Local | Papel |
|---|---|---:|---|
| `frontend` | Next.js 16 + React 19 + Tailwind 4 | `5173` | Vitrine cultural, `/estoque-e-pedidos`, `/laboratorio-de-desempenho`, `/monitoramento` e proxy `/api/v1/*`. |
| `catalog` | Python 3.13 + FastAPI + `origem_aed` | `3001` | Catálogo (JSON / PostgreSQL read-only), módulo comercial de estoque/pedidos multithread e gateway de recomendações. |
| `recommendation` | Python 3.13 + FastAPI + `ProcessPoolExecutor` | `3002` | Motor de recomendação HU-24 (cosseno + coocorrência) sequencial e paralelo. |
| `monitoring` | Python 3.13 + FastAPI + `psutil` + `origem_aed` | `3003` | Coletor multithread de SO, containers Docker (local), APIs HTTP e métricas reais de rede (latência, vazão, perda e jitter). |

### Limites da Infraestrutura Acadêmica Gratuita (Render Hobby — US\$ 0/mês)

| Recurso | Limite Oficial Render Free | Impacto no ORIGEM |
|---|---|---|
| Memória / CPU | 512 MB RAM / `< 1 vCPU` compartilhada | `recommendation` configurado com `MAX_WORKERS=2` para não estourar 512 MB. |
| Horas gratuitas | 750 h/mês por workspace | Suficiente para demonstrações intermitentes; serviços suspendem após 15 min ociosos. |
| Cold start | ~1 min ao acordar após suspensão | Primeira requisição após ociosidade demora mais. |
| Armazenamento | Disco efêmero (sem volumes persistentes) | Estoque/histórico em memória reiniciam a cada redeploy/suspensão. |
| Docker Socket | Indisponível em PaaS | `ENABLE_DOCKER_MONITOR=false` mantém `host`, `network` e `services` operacionais com degradação controlada em `containers`. |
| Banda mensal | 5 GB/mês (Hobby) | Adequado para apresentações e testes acadêmicos. |

---

## 2. Cenários Arquiteturais Planejados e Premissas

### Premissas de Dimensionamento
- **Tamanho médio de resposta:** páginas + imagens WebP otimizadas (~400 KB por sessão); chamadas REST JSON (~4 KB).
- **Razão leitura/escrita:** 90% leitura (vitrine, buscas, recomendações) / 10% escrita (pedidos, estoque, cadastro de artesãos).
- **Preços oficiais utilizados (Render, USD/mês, ref. dez/2026):**
  - Workspace: Hobby **\$0** (5 GB banda) · Pro **\$25** (25 GB banda, autoscaling).
  - Web Services / Workers: Free **\$0** (512 MB, <1 vCPU) · Starter **\$7** (512 MB, 0,5 vCPU) · Standard **\$25** (2 GB, 1 vCPU) · Pro **\$85** (4 GB, 2 vCPU).
  - PostgreSQL gerenciado: Entry 256 MB **\$6** · 0,5c-1g **\$19** · 1c-4g **\$55** · 2c-8g **\$100** (disco extra \$0,30/GB).
  - Key Value (Redis): 256 MB **\$10** · 1 GB **\$20** · 3 GB **\$60**.

---

### 2.1 Cenário 1 — Baixo Uso (MVP / Operação Inicial Regional)

- **Estimativa de carga:** até **100 usuários/dia**, picos de **10 usuários simultâneos**, ~**2–5 req/s**, ~500 peças no acervo, ~20 pedidos/dia.
- **Objetivo:** eliminar suspensão por inatividade e adotar banco relacional persistente com custo mínimo.

```mermaid
flowchart LR
    U["Compradores e Artesãos<br/>(HTTPS / TLS 1.3)"] --> FE["frontend (Next.js)<br/>Render Starter · 512 MB"]
    FE -->|"/api/v1/*"| CAT["catalog (FastAPI)<br/>Render Starter · 512 MB"]
    CAT -->|"HTTPS"| REC["recommendation (FastAPI)<br/>Render Starter · 512 MB"]
    CAT -->|"TLS / SQL"| PG[("Render Postgres Entry<br/>256 MB RAM")]
    MON["monitoring (FastAPI)<br/>Render Free · sob demanda"] -.->|"Health + Rede"| CAT
    MON -.->|"Health"| REC
```

---

### 2.2 Cenário 2 — Uso Moderado (Expansão Estadual em Pernambuco)

- **Estimativa de carga:** **1.000 a 5.000 usuários/dia**, picos de **100–200 usuários simultâneos**, **20–50 req/s**, ~5.000 peças, ~300 pedidos/dia (feiras culturais e datas comemorativas).
- **Objetivo:** separar cache/fila assíncrona (Redis), escalar `catalog` e `recommendation` com 2 instâncias e adotar banco com 1 GB RAM + CDN para mídias WebP.

```mermaid
flowchart LR
    U["Usuários / Polos PE"] --> CDN["CDN / Edge Cache<br/>(Assets WebP + TLS)"]
    CDN --> LB["Load Balancer Render"]
    LB --> FE["frontend (Next.js)<br/>2x Starter (512 MB)"]
    FE --> CAT["catalog (FastAPI)<br/>2x Standard (2 GB / 1 vCPU)"]
    CAT --> REC["recommendation (FastAPI)<br/>2x Standard (2 GB / 1 vCPU)"]
    CAT --> PG[("Render Postgres 0.5c-1g<br/>1 GB RAM + Backups")]
    CAT --> REDIS[("Render Key Value<br/>256 MB (Cache + Fila)")]
    MON["monitoring (FastAPI)<br/>1x Starter (512 MB)"] -.-> CAT
    MON -.-> REC
```

---

### 2.3 Cenário 3 — Alto Uso (Escala Nacional / Eventos de Pico)

- **Estimativa de carga:** **50.000+ usuários/dia**, picos de **1.500+ usuários simultâneos** (*flash crowds* em feiras como Fenearte), **200–500 req/s**, 50.000+ peças, 3.000+ pedidos/dia.
- **Objetivo:** alta disponibilidade com autoscaling horizontal (Render Pro Workspace), réplica de leitura PostgreSQL, Redis 1 GB para cache/rate-limiting/filas e workers dedicados de recomendação e notificações.

```mermaid
flowchart LR
    U["Tráfego Nacional"] --> CDN["CDN Global + WAF<br/>(Imagens e Páginas Estáticas)"]
    CDN --> LB["Load Balancer + Autoscaling"]
    LB --> FE["frontend (Next.js)<br/>3x Standard (2 GB)"]
    FE --> CAT["catalog (FastAPI)<br/>4x Pro (4 GB / 2 vCPU)"]
    CAT --> REC["recommendation (FastAPI)<br/>3x Pro (4 GB / 2 vCPU)"]
    CAT --> PGW[("Postgres Primário 2c-8g<br/>(Escritas ACID / Estoque)")]
    CAT --> PGR[("Postgres Read Replica 1c-4g<br/>(Vitrine / Buscas)")]
    CAT --> REDIS[("Render Key Value 1 GB<br/>Cache + Fila Assíncrona")]
    REDIS --> WRK["Workers Assíncronos<br/>2x Standard (Notificações/Pedidos)"]
    MON["Observabilidade + Monitoring<br/>1x Standard (2 GB)"] -.-> CAT
    MON -.-> REC
```

---

## 3. Orçamento Mensal Estimado por Cenário (USD/mês)

| Componente | Acadêmico Gratuito (Atual) | Cenário 1: Baixo Uso | Cenário 2: Uso Moderado | Cenário 3: Alto Uso |
|---|---:|---:|---:|---:|
| Workspace Render | \$0 (Hobby) | \$0 (Hobby) | \$25 (Pro) | \$25 (Pro) |
| `frontend` (Next.js) | \$0 (1x Free) | \$7 (1x Starter) | \$14 (2x Starter) | \$75 (3x Standard) |
| `catalog` (FastAPI) | \$0 (1x Free) | \$7 (1x Starter) | \$50 (2x Standard) | \$340 (4x Pro) |
| `recommendation` (FastAPI) | \$0 (1x Free) | \$7 (1x Starter) | \$50 (2x Standard) | \$255 (3x Pro) |
| `monitoring` (FastAPI) | \$0 (1x Free) | \$0 (1x Free) | \$7 (1x Starter) | \$25 (1x Standard) |
| Workers Assíncronos | — | — | — | \$50 (2x Standard) |
| PostgreSQL Gerenciado | \$0 (JSON local) | \$6 (Entry 256 MB) | \$19 (0,5c-1g) | \$155 (Primário \$100 + Réplica \$55) |
| Redis / Key Value | — | — | \$10 (256 MB) | \$20 (1 GB) |
| **Total Mensal Estimado** | **US\$ 0,00** | **US\$ 27,00** | **US\$ 175,00** | **US\$ 945,00** |

*Nota: valores baseados exclusivamente na tabela pública do Render (dez/2026); tráfego excedente acima da franquia do plano ou CDN externa (ex.: Cloudflare Free \$0 / Pro \$20) pode ser adicionado conforme crescimento de mídia.*

---

## 4. Justificativa das Escolhas e Estratégias de Escalabilidade

- **Plataforma única (Render):** reduz complexidade operacional, mantém os 4 `Dockerfile`s já validados pelo Docker Compose local e permite deploy declarativo via `render.yaml` com custo zero na entrega acadêmica.
- **Escalabilidade horizontal sem estado (*stateless*):** `frontend` e `recommendation` não guardam estado persistente, escalando por réplicas atrás do Load Balancer.
- **Migração de estado do `catalog`:** no perfil acadêmico o estoque reside em memória (`origem_aed`); nos cenários pagos (1→3), o estado transacional migra para PostgreSQL com `SELECT ... FOR UPDATE` e Redis para cache de catálogo e fila distribuída de pedidos.
- **Isolamento de carga CPU-bound:** manter `recommendation` separado do `catalog` impede que lotes de recomendação saturem a latência da vitrine.

---

## 5. Plano de Implantação, Migração, Critérios de Evolução e Rollback

### 5.1 Fases de Implantação e Migração

1. **Fase 0 — Acadêmica Gratuita (Atual):** deploy dos 4 serviços via `render.yaml` no Render Free após CI verde (`.github/workflows/deploy.yml`); `USE_POSTGRES=false`, `ENABLE_DOCKER_MONITOR=false`, dados em `catalogo.json` + memória.
2. **Fase 1 — Migração para Baixo Uso:** provisionar Render Postgres Entry; executar DDL/migrations versionadas (`references/modelagem-inicial-origem.sql`); importar carga inicial de `catalogo.json`; alternar `USE_POSTGRES=true` e mover os 3 serviços principais para plano Starter (\$7/mês).
3. **Fase 2 — Migração para Uso Moderado:** ativar Render Pro Workspace, adicionar Redis 256 MB (cache de leitura + fila de pedidos/notificações), duplicar instâncias de `catalog` e `recommendation` (2x Standard) e ativar CDN para `/media/*`.
4. **Fase 3 — Migração para Alto Uso:** habilitar autoscaling (2→4+ réplicas), provisionar Read Replica do PostgreSQL direcionando `GET /api/v1/produtos` e `GET /api/v1/artesaos` para leitura e manter `POST /api/v1/pedidos` no primário.

### 5.2 Critérios Objetivos de Evolução entre Cenários

| Transição | Gatilhos Objetivos (Monitoramento / `/monitoramento`) |
|---|---|
| **Acadêmico → Baixo Uso** | Necessidade de operação 24/7 sem *cold start*, persistência definitiva de pedidos ou consumo > 600 h/mês do limite gratuito (750 h). |
| **Baixo → Moderado** | CPU sustentada > 70% por 15 min, RAM > 80% do limite de 512 MB, latência P95 > 300 ms em `/api/v1/produtos` ou > 15 req/s contínuos. |
| **Moderado → Alto** | Tráfego > 50 req/s, conexões simultâneas no PostgreSQL > 70% do pool, fila de pedidos com atraso > 5 s ou picos sazonais (Fenearte/Natal). |

### 5.3 Estratégia de Rollback

- **Aplicação (containers):** cada deploy no Render mantém histórico imutável de builds; em caso de falha de health check (`/health`, `/api/v1/health`) ou regressão detectada em `/monitoramento`, executa-se *Instant Rollback* para o deploy anterior aprovado pelo CI (< 2 min) ou `git revert` na branch + disparo do workflow `deploy.yml`.
- **Banco de dados:** migrations devem ser *backward-compatible* (expand-and-contract); antes de qualquer migração de schema, realizar snapshot/backup sob demanda no PostgreSQL para restauração pontual (PITR).
- **Chave de contingência (`USE_POSTGRES=false`):** caso o banco remoto fique indisponível durante uma migração, o `catalog-service` já possui fallback automático e testado para `local_json_only`.

