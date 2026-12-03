# Topologia de Rede, Fluxo do Domínio e Protocolos — ORIGEM

Este documento formaliza a **topologia de rede**, os **fluxos reais do domínio artesanal**, os **requisitos de rede derivados do negócio**, a **justificativa técnica dos protocolos** e a **interpretação das métricas reais de rede** implementadas na Frente B (`services/monitoring-service/monitoring/network.py`).

---

## 1. Diagrama da Topologia Atual (Implementada)

```mermaid
flowchart TB
    subgraph Internet["Zona Pública (Clientes e Polos de PE)"]
        CLI["Navegador Comprador / Professor<br/>(HTTP local / HTTPS nuvem)"]
        ART["Artesãos / Polos Culturais<br/>(Caruaru, Bezerros, Pesqueira, Tracunhaém, Passira)"]
    end

    subgraph Edge["Borda / Proxy Reverso"]
        NEXT["origem-frontend (Next.js)<br/>Porta 5173 local / 443 HTTPS Render<br/>Rewrite /api/v1/*"]
    end

    subgraph Core["Rede Interna de Serviços (Docker Bridge local / HTTPS Render)"]
        CAT["origem-catalog (FastAPI)<br/>Porta 3001 · REST/JSON<br/>Catálogo + Estoque/Pedidos AED"]
        REC["origem-recommendation (FastAPI)<br/>Porta 3002 · REST/JSON<br/>ProcessPoolExecutor"]
        MON["origem-monitoring (FastAPI)<br/>Porta 3003 · REST/JSON<br/>Threads: host, containers, services, network"]
    end

    subgraph External["Fontes de Dados e Sondas"]
        JSON[("catalogo.json<br/>(embutido no container)")]
        PG[("PostgreSQL / Supabase<br/>TCP 5432 · TLS (opcional read-only)")]
        DSOCK[("/var/run/docker.sock<br/>Unix Socket (apenas local)")]
        PROBE["Alvo de Sonda de Rede (1.1.1.1)<br/>ICMP Echo / Fallback TCP 443"]
    end

    CLI -->|"HTTP/HTTPS (TCP)"| NEXT
    ART -->|"HTTP/HTTPS (TCP)"| NEXT
    NEXT -->|"HTTP/HTTPS REST /api/v1/*"| CAT
    CLI -->|"Polling GET 5s /api/v1/monitoring/*"| MON
    CAT -->|"POST /recommendations (HTTP/JSON)"| REC
    REC -->|"GET /api/v1/produtos & /cestas"| CAT
    CAT --> JSON
    CAT -.->|"SELECT READ ONLY"| PG
    MON -->|"GET /health (HTTP)"| CAT
    MON -->|"GET /health (HTTP)"| REC
    MON -.->|"GET /containers/json (Unix Socket)"| DSOCK
    MON -->|"ICMP / TCP 443 (4 sondas/ciclo)"| PROBE
```

### Tabela de Componentes, Portas e Protocolos

| Origem | Destino | Porta (Local / Nuvem) | Protocolo | Finalidade |
|---|---|---|---|---|
| Navegador | `frontend` (Next.js) | `5173` / `443` | HTTP/1.1 (local) · HTTPS/TLS 1.3 (Render) | Entrega da interface SSR/CSR e ativos WebP. |
| `frontend` (rewrite) | `catalog` (FastAPI) | `3001` / `443` | HTTP/REST + JSON sobre TCP | Proxy transparente de `/api/v1/*` (catálogo, estoque, pedidos, laboratório). |
| Navegador (`/monitoramento`) | `monitoring` (FastAPI) | `3003` / `443` | HTTP/HTTPS GET + JSON (polling 5 s) | Leitura de `/snapshot` e `/events` com `CORS_ORIGINS` e token opcional. |
| `catalog` | `recommendation` | `3002` / `443` | HTTP/REST + JSON (`httpx.AsyncClient`) | Requisições de recomendação única e em lote. |
| `recommendation` | `catalog` | `3001` / `443` | HTTP/REST + JSON (`httpx.AsyncClient`) | Consulta ao vivo de produtos e cestas. |
| `monitoring` | `1.1.1.1` (configurável) | ICMP / TCP `443` | ICMP Echo (`ping`) / Fallback TCP handshake | Medição real de latência, jitter e perda de pacotes. |
| `monitoring` | Docker Engine | Unix Socket | HTTP sobre UDS (`/var/run/docker.sock`) | Métricas de containers no ambiente Docker local (desativado no Render). |

---

## 2. Fluxo do Domínio: Coleta, Produção, Artesãos, Pedidos e Entregas

O diagrama abaixo diferencia explicitamente o que **já está implementado na branch `David`** (linhas contínuas) do que é **planejado para evolução de produção** (linhas tracejadas):

```mermaid
flowchart LR
    subgraph Implementado["Implementado na branch David"]
        P1["1. Vitrine e Catálogo<br/>(Artesãos e Peças de PE)"]
        P2["2. Gestão de Estoque (AED)<br/>LinkedList + Hash + BST + Binária"]
        P3["3. Recebimento e Processamento<br/>Fila FIFO + Inserção Ordenada + Threads"]
        P4["4. Histórico e Estorno<br/>Pilha LIFO + Desfazer"]
        P5["5. Recomendação HU-24<br/>Cosseno + Coocorrência"]
        P6["6. Monitoramento Real<br/>SO + Containers + APIs + Rede"]
    end

    subgraph Planejado["Planejado (Evolução Futura — Fora do Escopo Atual)"]
        F1["Coleta de Matéria-Prima<br/>e Registro de Produção nos Polos"]
        F2["Gateway de Pagamento Real<br/>(PIX / Cartão)"]
        F3["Integração de Transportadoras<br/>(Cotação, Etiqueta e Rastreamento)"]
    end

    F1 -.->|"Cadastro de novas peças"| P1
    P1 --> P2
    P1 --> P5
    P2 --> P3
    P3 --> P4
    P3 -.->|"Checkout financeiro"| F2
    F2 -.->|"Despacho logístico"| F3
    P6 -.->|"Observabilidade contínua"| P2
```

---

## 3. Requisitos de Rede Derivados das Necessidades do Marketplace

| ID | Necessidade do Negócio (ORIGEM) | Requisito de Rede Derivado | Métrica Alvo |
|---|---|---|---|
| **RN-01** | Artesãos acessam a plataforma a partir de polos no interior de PE (Alto do Moura, Bezerros, Pesqueira, Passira, Tracunhaém) frequentemente via 4G/banda limitada. | Imagens otimizadas em WebP e payload JSON compacto para suportar enlaces de baixa largura de banda. | Carregamento funcional em enlaces $\ge 2\text{ Mbps}$ com ativos WebP < 150 KB. |
| **RN-02** | Navegação fluida na vitrine, buscas (Hash/BST/Binária) e recomendações inter-serviços (`catalog ↔ recommendation`). | Baixa latência fim a fim nas chamadas REST síncronas e timeouts explícitos (`httpx`). | Latência P95 de rede $\le 150\text{ ms}$; resposta de leitura da API $\le 300\text{ ms}$ (RNF-03). |
| **RN-03** | Pedidos concorrentes sobre peças exclusivas (estoque 1–5 unidades) não podem sofrer duplicação por retransmissão descontrolada. | Transporte confiável orientado à conexão (TCP) com entrega ordenada e proteção contra *overselling* no servidor. | Perda de pacotes em enlace estável $\le 1\%$; zero corrupção de saldo sob concorrência. |
| **RN-04** | Painel `/monitoramento` acompanha saúde e rede em tempo quase real sem exigir infraestrutura complexa de broker. | Polling HTTP periódico (5 s) com respostas JSON enxutas (< 15 KB) e reconexão automática (`AbortController`). | Vazão de controle < 5 KB/s por operador conectado; jitter estável ($\le 20\text{ ms}$). |
| **RN-05** | Proteção de dados pessoais (LGPD, RNF-11) e endpoints administrativos/monitoramento na nuvem. | Criptografia em trânsito (TLS 1.3 / HTTPS no Render), CORS restrito por origem (`CORS_ORIGINS`) e token opcional em header (`X-Monitoring-Token` / `X-Admin-Token`). | 100% do tráfego externo em HTTPS na nuvem; 401 para acessos sem token quando habilitado. |

---

## 4. Justificativa Técnica dos Protocolos Escolhidos

| Camada / Protocolo | Escolha no ORIGEM | Por que foi escolhido | Alternativas Avaliadas e Motivo da Não Adoção Agora |
|---|---|---|---|
| **Transporte: TCP** | Usado por HTTP/HTTPS e fallback de sonda (`socket.create_connection`) | Garante entrega confiável, controle de fluxo e ordenação — indispensável para pedidos, baixa de estoque e contratos REST. | **UDP:** sem garantia de entrega/ordem; inadequado para transações de pedidos/estoque. |
| **Aplicação: HTTP/1.1 + REST + JSON** | Comunicação `frontend ↔ catalog ↔ recommendation` e `frontend ↔ monitoring` | Interoperabilidade nativa com navegadores, proxy do Next.js, Swagger/OpenAPI automático no FastAPI, depuração simples via `curl` e suporte universal em PaaS gratuitos (Render). | **gRPC:** exige HTTP/2 binário, geração de `.proto` e proxy gRPC-Web no navegador — complexidade desnecessária para o escopo.<br>**GraphQL:** adiciona camada de schema/resolver sem ganho para endpoints simples. |
| **Segurança: HTTPS / TLS 1.3** | Terminação TLS automática no Render (produção/nuvem) | Protege payloads e headers de autenticação contra interceptação em redes públicas/móveis sem custo adicional. | HTTP puro na internet violaria RNF-11 (LGPD). |
| **Atualização do painel: Polling HTTP (5 s)** | `useMonitoring.ts` consultando `/snapshot` e `/events` | Simples, *stateless*, tolerante a *cold start*/reconexão no Render Free e sem necessidade de manter conexões persistentes abertas. | **WebSockets / SSE:** maior custo de gerenciamento de estado em reconexões e proxies gratuitos. |
| **Sondagem de rede: ICMP (`ping`) + Fallback TCP** | `monitoring/network.py` | ICMP mede RTT e perda de pacotes diretamente na camada IP sem overhead de aplicação; o fallback TCP (`443`) garante medição real mesmo em containers sem `CAP_NET_RAW`. | Usar apenas status HTTP confundiria falha de aplicação com perda de pacotes de rede. |

---

## 5. Interpretação das Métricas Reais de Rede (Frente B)

Na implementação real de [`services/monitoring-service/monitoring/network.py`](../services/monitoring-service/monitoring/network.py):

- **Latência (Atual, Média e P95 — `ms`):** mede o tempo de ida e volta (RTT) real das sondas ICMP/TCP. Na captura real de 03/12/2026 (`1.1.1.1`), obteve-se **atual `113,0 ms`**, **média `114,25 ms`** e **P95 `115,85 ms`**. A proximidade entre média e P95 demonstra ausência de cauda longa (*tail latency*).
- **Jitter (`ms`):** média das diferenças absolutas entre RTTs consecutivos. O valor real medido (**`1,333 ms`**) caracteriza enlace estável (< 15 ms); valores acima de 30 ms indicam instabilidade/congestionamento.
- **Perda de pacotes (`%`):** razão entre sondas não respondidas e enviadas. O valor real (**`0,0%`**, 4/4 respostas) comprova integridade do caminho de rede; perdas > 2% degradam throughput TCP por retransmissões.
- **Vazão RX/TX (`B/s` e `Mbps`) e Descartes/Erros de interface:** derivados exclusivamente de `psutil.net_io_counters()` em intervalos reais $\Delta t > 0$, separados da perda de sondas e das falhas HTTP. Permite detectar saturação de interface ou descartes no kernel do SO/container.

---

## 6. Limitações da Infraestrutura Acadêmica

1. **Docker Desktop / WSL2 (local):** `psutil.net_io_counters()` mede as interfaces da VM Linux que executa o Docker Engine, e não a placa Wi-Fi/Ethernet física do Windows.
2. **Render Free (nuvem):** sem rede privada entre serviços (comunicação entre `catalog` e `recommendation` trafega via HTTPS público do Render), suspensão após 15 min ociosos (~1 min de *cold start*), ausência de `/var/run/docker.sock` e possível restrição de ICMP (automaticamente coberta pelo fallback `tcp_connect`).
3. **Fluxos logísticos/financeiros externos:** pagamento real (PIX/cartão) e APIs de transportadoras permanecem fora do escopo (conforme `docs/01-requisitos-e-arquitetura/06-requisitos-nao-funcionais-e-arquitetura.md`), sendo representados apenas no planejamento da topologia de domínio.

