# Roteiro de Apresentação Final — Projeto ORIGEM (10 Minutos + Perguntas da Banca)

Este roteiro foi desenhado para uma apresentação **direta, técnica e de ~10 minutos**, cobrindo integralmente **Estruturas de Dados, Concorrência com Threads, Infraestrutura/Docker/CI-CD e Topologia/Redes**, seguida de uma seção complementar de perguntas e respostas da banca.

---

## Preparação Antes de Começar (2 minutos antes da banca)

### Abas do navegador para deixar abertas
1. `http://localhost:5173` (Vitrine do ORIGEM)
2. `http://localhost:5173/estoque-e-pedidos` (Painel de AED + Concorrência comercial)
3. `http://localhost:5173/monitoramento` (Painel de Infraestrutura + Métricas reais de Rede)
4. `http://localhost:5173/laboratorio-de-desempenho` (Benchmark paralelo do recomendador)
5. `http://localhost:3001/docs` (Swagger OpenAPI do `catalog-service`)
6. GitHub Actions do repositório (`.github/workflows/build-test.yml` e `deploy.yml`) e URL pública do Render (caso já publicada)

### Arquivos abertos no VS Code (para mostrar rápido)
- `services/origem_aed/structures.py` e `algorithms.py` e `concurrency.py`
- `services/catalog-service/app/inventory.py`
- `services/monitoring-service/monitoring/network.py`
- `compose.yaml` e `render.yaml`

### Comandos para subir o ambiente (em máquina com Docker)
```sh
docker compose up --build -d --wait
docker compose ps
```
*(Sem Docker: subir os 3 serviços FastAPI com `.venv` e o frontend com `npm run dev`.)*

---

## Apresentação Principal (~10 minutos)

### Minuto 0:00 – 1:00 | Abertura e Visão Geral da Arquitetura
- **O que abrir:** Aba 1 (`http://localhost:5173`) e `compose.yaml`.
- **O que falar:**
  > "O ORIGEM é um marketplace de artesanato e economia criativa de Pernambuco. A aplicação roda em 4 containers independentes: `frontend` em Next.js, `catalog` em FastAPI (que também hospeda o módulo comercial de estoque e pedidos), `recommendation` em FastAPI (motor de recomendação paralelo) e `monitoring` em FastAPI (coletor multithread de SO, containers, APIs e métricas reais de rede). Todas as estruturas de dados próprias e primitivas de concorrência ficam no pacote compartilhado `services/origem_aed/`, reutilizado sem duplicação tanto no domínio comercial quanto no monitoramento."

---

### Minuto 1:00 – 3:30 | Estruturas de Dados Aplicadas ao Domínio Comercial (Frente A)
- **O que abrir:** Aba 2 (`http://localhost:5173/estoque-e-pedidos`) + breve passada em `services/catalog-service/app/inventory.py`.
- **O que clicar e fazer ao vivo:**
  1. Na tabela de estoque, clique em **"Alternar para Ordem da BST"** e depois volte para **"Lista Encadeada"**.
     - **Fale:** "O estoque vivo é mantido em `LinkedList` própria, e sincronizado sob lock com `HashTable` por código, `SearchTree` (BST) e vetor ordenado."
  2. Clique em **`+1`** e **`-1`** na peça `p01`.
  3. Na seção **"Consulta por Hash, BST ou Busca Binária"**, digite `p01` e clique em **Buscar** testando **Tabela Hash**, **BST** e **Busca Binária**.
     - **Fale:** "Cada consulta executa o algoritmo real implementado do zero em `origem_aed`, retornando complexidade e tempo em microsegundos: $O(1)$ esperado na Hash, $O(h)$ na BST e $O(\log n)$ na Busca Binária."
  4. Na seção **"Criar pedido"**, crie um pedido de prioridade **1 · Urgente** para `p01`.
     - **Fale:** "Todo pedido entra na `Queue` FIFO para registrar a ordem exata de chegada e, separadamente, é inserido via `ordered_insert` numa lista priorizada por `(prioridade, sequencia)` — priorizando pedidos urgentes e mantendo estabilidade FIFO em empates. Como vendemos artesanato durável, a priorização usa prioridade de pedido sem forçar validade artificial."
  5. Na seção **"Histórico (Pilha LIFO) e Desfazer"**, clique em **"Desfazer última"**.
     - **Fale:** "A `Stack` empilha cada mutação; o desfazer estorna o pedido concluído sob `Lock` e devolve o saldo ao estoque. Se desfazer uma entrada violasse saldo $\ge 0$, o sistema bloqueia com HTTP 409."
  - **Nota de transparência:** "Como informado no topo da tela, a persistência deste módulo é em memória para fins acadêmicos, sem alterar o banco remoto."

---

### Minuto 3:30 – 5:00 | Concorrência Real com Threads e Benchmarks Sintéticos
- **O que clicar / executar:**
  1. Na Aba 2 (`/estoque-e-pedidos`), clique em **"Simular 10 threads concorrentes"** sobre `p01` (saldo 5).
     - **Fale:** "10 threads produtoras são sincronizadas por `Barrier` e disputam simultaneamente as 5 unidades de `p01` através do `SyncBuffer` (`CircularQueue` + `Condition`) e de threads consumidoras reais (`threading.Thread`). O resultado é determinístico: **5 concluídos, 5 rejeitados, saldo final 0 — zero overselling e zero saldo negativo**."
  2. No terminal, execute a prova com e sem sincronização:
     ```sh
     PYTHONPATH=services/monitoring-service python -m monitoring.concurrency
     ```
     - **Mostre:** `{'esperado': 4, 'sem_lock': 1, 'com_lock': 4}`.
  3. No terminal (ou mostrando a tabela de `docs/aed-estoque-pedidos.md`), execute/mostre o benchmark sintético em **100, 1.000 e 5.000** registros:
     ```sh
     python benchmarks/benchmark_inventory_aed.py
     ```
     - **Fale:** "Ao crescer 50× o volume (100 → 5.000), a busca Hash permanece praticamente constante (~1,5 → 1,7 ms em 500 buscas, $O(1)$ esperado), BST e Busca Binária crescem logaritmicamente (~1,5 → 2,4 ms, $O(\log n)$) e a inserção ordenada de $N$ pedidos cresce quadraticamente (0,16 → 377 ms, $O(n^2)$ acumulado)."

---

### Minuto 5:00 – 7:30 | Monitoramento e Métricas Reais de Rede (Frente B)
- **O que abrir:** Aba 3 (`http://localhost:5173/monitoramento#rede`) e `services/monitoring-service/monitoring/network.py`.
- **O que mostrar e falar:**
  1. **Separação das fontes:** "O painel atualiza a cada 5 s com dados reais de 4 threads produtoras: `host`, `network`, `containers` e `services`."
  2. **Seção Rede:** aponte os badges (**Sondas ICMP/TCP** e **Interface SO**), a interpretação automática e os 4 cards:
     - **Latência (Atual, Média, P95 em ms):** RTT real de rajadas ICMP (`ping`) com fallback automático para handshake TCP (`socket.create_connection`) em ambientes restritos. P95 calculado com nosso `merge_sort`.
     - **Perda de pacotes (%) e Jitter (ms):** perda real das sondas (`(enviados - recebidos) / enviados * 100`) e jitter pela média de $|\Delta L_i|$ entre RTTs consecutivos ($\ge 2$ amostras).
     - **Vazão RX/TX (B/s e Mbps):** delta temporal real de `psutil.net_io_counters()` entre duas coletas (protegido contra reinício de contadores — retorna `Sem leitura`, nunca zero inventado).
     - **Descartes e Erros de interface (`dropin/dropout`, `errin/errout`):** exibidos separadamente da perda de sondas e das falhas HTTP.
  3. **Tabela de histórico recente:** mostre a evolução das últimas coletas.
  4. *(Opcional se com Docker)* Execute `docker compose stop recommendation` e mostre o evento `down` aparecer em **Eventos**, depois `docker compose start recommendation` para mostrar `up`.

---

### Minuto 7:30 – 9:30 | Infraestrutura, CI/CD, Topologia e 3 Cenários em Nuvem (Frentes C, D e E)
- **O que abrir:** `docs/topologia-e-redes.md`, `docs/arquitetura-nuvem-e-custos.md`, `.github/workflows/build-test.yml`, `.github/workflows/deploy.yml` e `render.yaml`.
- **O que falar:**
  1. **Topologia e Protocolos (`docs/topologia-e-redes.md`):**
     - Mostre o diagrama de topologia e o diagrama de fluxo do domínio (destacando claramente o que está implementado vs planejado).
     - Justifique os protocolos: TCP para confiabilidade de pedidos/estoque, HTTP/REST+JSON para interoperabilidade e OpenAPI, TLS 1.3 (HTTPS) na nuvem, polling 5 s por simplicidade *stateless* e ICMP/TCP para medição real de rede.
  2. **3 Cenários e Orçamento (`docs/arquitetura-nuvem-e-custos.md`):**
     - **Acadêmico Gratuito (Render Free):** **US\$ 0/mês** (512 MB RAM, 750 h/mês, suspensão após 15 min, `ENABLE_DOCKER_MONITOR=false`).
     - **Cenário 1 — Baixo Uso (até 100 usuários/dia):** **US\$ 27/mês** (3x Starter + Postgres Entry).
     - **Cenário 2 — Uso Moderado (1k–5k usuários/dia):** **US\$ 175/mês** (Pro Workspace + réplicas Standard + Postgres 1 GB + Redis 256 MB + CDN).
     - **Cenário 3 — Alto Uso (50k+ usuários/dia / Fenearte):** **US\$ 945/mês** (Autoscaling Pro + Read Replica Postgres + Redis 1 GB + Workers assíncronos).
     - Cite os gatilhos objetivos de migração e o rollback rápido via histórico de deploys do Render + `USE_POSTGRES=false`.
  3. **CI/CD e Deploy em Nuvem:**
     - Mostre `build-test.yml` (CI rodando todas as suítes `pytest` + build/smoke do Compose) e `deploy.yml` (CD disparando Render Deploy Hooks somente após CI verde).
     - Se o deploy no Render já estiver publicado, abra a URL pública `https://origem-frontend.onrender.com` e `/monitoramento` demonstrando a degradação controlada de Containers (sem Docker Socket) enquanto Rede, Hardware e Serviços seguem ativos.

---

### Minuto 9:30 – 10:00 | Encerramento
- **O que falar:**
  > "Com isso, cobrimos todas as estruturas de dados e concorrência no domínio comercial de estoque e pedidos, o monitoramento real de infraestrutura e rede, os testes automatizados e benchmarks sintéticos, e o planejamento completo de topologia, nuvem, custos e CI/CD. Estamos à disposição para perguntas."

---

## Seção Complementar — Perguntas Prováveis da Banca e Respostas Objetivas

1. **"Por que usar `LinkedList` + `HashTable` + `SearchTree` + vetor ordenado ao mesmo tempo?"**
   - *Resposta:* Cada estrutura resolve um requisito distinto da rubrica e expõe trade-offs reais: `LinkedList` mantém o estoque sequencial, `HashTable` garante lookup $O(1)$ esperado por código, `SearchTree` permite percurso ordenado sem reordenar o vetor inteiro e o vetor ordenado permite comparar `binary_search` ($O(\log n)$). Todas permanecem sincronizadas sob o mesmo `threading.Lock`.
2. **"Qual a diferença entre a fila FIFO e a lista priorizada de pedidos?"**
   - *Resposta:* A `Queue` FIFO (`_fila_recebimento`) registra a ordem cronológica exata de chegada das requisições. A lista priorizada (`_fila_saida_priorizada`) usa `ordered_insert` pela chave `(prioridade, sequencia)` para despachar pedidos urgentes primeiro, usando `sequencia` como critério de desempate estável (FIFO em prioridades iguais).
3. **"Por que não usaram data de validade nos produtos?"**
   - *Resposta:* Porque o domínio do ORIGEM é artesanato cultural durável (cerâmica, xilogravura, renda renascença, couro). Aplicamos a priorização por **prioridade do pedido** (urgente/expressa/padrão), que é aderente ao negócio real.
4. **"Qual a diferença entre as threads do `catalog`/`monitoring` e o `ProcessPoolExecutor` do `recommendation`?"**
   - *Resposta:* No `catalog` e no `monitoring` usamos **threads reais (`threading.Thread`)** com memória compartilhada protegida por `Lock` e `Condition` (`SyncBuffer`), pois o trabalho é coordenação de fila/estoque e I/O. No `recommendation` o cálculo de similaridade de cosseno é **CPU-bound**, então usamos **multiprocessamento (`ProcessPoolExecutor`)** para contornar o GIL do Python.
5. **"Como vocês garantem que perda de pacotes não é erro HTTP nem erro de interface?"**
   - *Resposta:* São três fontes distintas no código: `services` mede HTTP `/health`; `network.py` mede perda de pacotes por sondas reais de rede (`ping` ICMP ou fallback TCP handshake) e, separadamente, lê `dropin/dropout` e `errin/errout` de `psutil.net_io_counters()`.
6. **"O que acontece se o serviço rodar no Render sem Docker Socket ou sem permissão de ICMP?"**
   - *Resposta:* Em `monitoring/api.py`, `ENABLE_DOCKER_MONITOR=false` (ou ausência do socket) isola a falha apenas em `containers`, mantendo `host`, `network` e `services` ativos. Em `network.py`, se `ping` falhar por permissão, o coletor alterna automaticamente para `socket.create_connection` (TCP handshake real) e exibe `TCP handshake (fallback)` no painel.
7. **"Se reiniciar o servidor, os pedidos do estoque em memória somem?"**
   - *Resposta:* Sim — isso está documentado explicitamente no código, na tela `/estoque-e-pedidos` e em `docs/aed-estoque-pedidos.md`. A persistência em memória é deliberadamente acadêmica para demonstrar AED e concorrência sem alterar o schema do banco remoto; o plano de migração para PostgreSQL transacional está descrito em `docs/arquitetura-nuvem-e-custos.md`.

