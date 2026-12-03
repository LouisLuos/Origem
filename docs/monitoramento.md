# AED e monitoramento do Origem

## Execução

Na raiz do repositório, com Docker Engine em modo Linux e Docker Compose v2:

```sh
docker compose up --build -d --wait
python services/monitoring-service/tests/smoke_compose.py
docker compose down
```

O teste de aceite usa apenas a biblioteca padrão do Python no host. Aguarda duas coletas de CPU do Docker. O painel atende em http://localhost:5173/monitoramento e consulta a API real pelo navegador a cada cinco segundos. O catálogo atende em 3001, a recomendação em 3002 e a documentação da API em http://localhost:3003/docs. Os serviços usam DNS interno do Compose. O catálogo inicia com seu JSON versionado.

```mermaid
flowchart LR
  Web[Next.js] --> Cat[FastAPI catálogo]
  Web -->|Serve /monitoramento| Painel[Painel no navegador]
  Painel -->|GET snapshot e events a cada 5 s| API
  Cat --> Rec[FastAPI recomendação]
  Rec --> Cat
  OS[SO do Engine Linux] --> H[Thread de hardware]
  D[Docker Engine] --> C[Thread de containers]
  Cat --> S[Thread de sondagem HTTP]
  Rec --> S
  H --> B[Fila circular sincronizada]
  C --> B
  S --> B
  B --> P[Thread consumidora]
  P --> API[FastAPI monitoramento]
```

Python e FastAPI preservam a stack dos serviços. Threads permitem sobrepor as esperas de HTTP, Docker e CPU. Um consumidor publica as últimas amostras e registra transições em memória sob lock. Execute o monitor com **um worker Uvicorn** para manter uma única sequência de eventos. O Compose já usa essa configuração.

## Contrato para o frontend

Base no navegador local: `http://localhost:3003/api/v1/monitoring`. Em código executado dentro do container Next.js: `http://monitoring:3003/api/v1/monitoring`. CORS habilitado para localhost e 127.0.0.1 na porta 5173. A definição completa de tipos e nulabilidade está em `http://localhost:3003/openapi.json`. A documentação interativa está em `/docs`.

| GET | Resposta |
| --- | --- |
| `/snapshot` | Objeto com `host`, `containers`, `services`, `network`, `sampled_at`, `errors` e `memory_threshold_percent`. Cada fonte tem seu próprio timestamp UTC e intervalo. |
| `/network` | Última amostra real de rede (`NetworkSample`) com latência (atual/média/P95), jitter, perda de pacotes, vazão RX/TX, descartes/erros de interface e histórico recente. Retorna 503 se ainda sem amostra. |
| `/services/{name}` | Última sondagem de `catalog` ou `recommendation`. 404 para nome desconhecido após a primeira amostra, 503 para fonte sem amostra. |
| `/events?after=0&limit=100` | Array crescente por ID. `after` é exclusivo. Limite de 1 a 256, 422 para parâmetros inválidos. |
| `/events/{id}` | Evento com `id`, `timestamp`, `source`, `kind` e `state`. 404 se expirado ou inexistente. |
| `/health` (na raiz da API) | Disponibilidade HTTP do próprio monitor. O estado individual de cada fonte fica no snapshot. |

**Renderização.** Consulte o snapshot a cada cinco segundos. Campo de fonte `null` com timestamp ausente indica inicialização. Campo `null` com entrada em `errors` indica falha da última tentativa. Array vazio indica coleta bem-sucedida sem itens. Exiba valores indisponíveis como “sem leitura”. Um zero recebido é uma medição válida.

| Fonte | Campos e unidades |
| --- | --- |
| `host` | `cpu_percent_per_core` na ordem das CPUs lógicas, `memory_total_bytes`, `memory_used_bytes` (total menos disponível), `memory_percent`, `disk_total_bytes`, `disk_used_bytes`, `disk_percent`, `disk_path`, `disk_read_bytes` e `disk_write_bytes` acumulados dos dispositivos visíveis. `processes`, `visible_threads`, `processes_without_thread_count` e `top_processes_by_threads` com PID, nome e número de threads. |
| `containers[]` | `id`, `name`, `status`, `cpu_percent` (100% equivale a um núcleo), `cpu_limit_cores`, `cpuset`, `memory_usage_bytes` (uso bruto do Engine), `memory_limit_bytes` (limite configurado), `restarts`, `oom_killed`, `stats_available`. |
| `services[]` | `name`, `healthy`, `http_status` (null em falha de transporte), `latency_ms` incluindo o tempo da tentativa, `uptime_seconds` informado pela própria API desde a inicialização. Em falha que impeça obter o uptime, o valor é null. |
| `network` | `probe_target`, `probe_method` (`icmp` ou `tcp_connect`), `probe_available`, `probe_error`, `probes_sent`, `probes_received`, `latency_current_ms`, `latency_avg_ms`, `latency_p95_ms`, `jitter_ms`, `packet_loss_percent`, `interface_available`, `rx_bytes_per_sec`, `tx_bytes_per_sec`, `rx_mbps`, `tx_mbps`, `packets_dropped_in/out`, `errors_in/out`, `interval_dropped_in/out`, `interval_errors_in/out` e `history[]` (últimas 30 amostras). |

**Eventos e alertas.** `kind=health` registra `up/down`. `kind=memory` registra entrada em `high` e recuperação em `normal`. `kind=container` registra estado do Engine, remoção observada, mudança de contador de reinícios e `oom_killed` observado. `kind=collection` registra indisponibilidade e recuperação de uma fonte. Datas em UTC. Os últimos 256 eventos ficam na memória. Ao reiniciar o monitor os IDs recomeçam. Após reinício ou lacuna na sequência, releia a janela retida a partir de zero. Para identificar alertas ativos desde a primeira consulta, compare a RAM do host e o uso/limite de cada container com `memory_threshold_percent`.

## Origem e limites das métricas

- **SO.** Com `pid: host`, psutil lê as CPUs lógicas, RAM e processos visíveis do Linux que executa o Engine. Com Docker Desktop/WSL2, o Linux medido é o da VM. Processos podem encerrar durante a amostragem ou restringir a leitura de threads. O campo de contagem indisponível explicita a cobertura.
- **Disco.** O Compose monta apenas o arquivo Linux `/etc/os-release` como `/host-disk-marker`. A consulta de capacidade mede o filesystem que contém esse arquivo no host do Engine. Esse caminho de origem precisa existir. Fora do Compose, o coletor usa o volume raiz local. Os contadores de I/O são cumulativos e dependem dos dispositivos expostos ao kernel.
- **Docker.** A thread conversa com o socket Unix do Engine e filtra pelo projeto Compose. A primeira leitura de CPU é null até haver dois contadores válidos. Containers parados conservam os dados de inspect. Limites não configurados são null. `oom_killed` reflete `State.OOMKilled` no instante do inspect. Eventos ocorridos inteiramente entre duas coletas podem escapar. O socket oferece acesso privilegiado ao Engine mesmo com montagem `:ro`. O coletor faz apenas GET e publica campos selecionados. Use em ambiente local de confiança.
- **Serviços.** As duas APIs são sondadas pelos endpoints de saúde já existentes. Cada tentativa tem timeout de três segundos de operação HTTP. O frontend também aparece entre os containers. Os valores de uptime das APIs usam relógio monotônico.
- **Amostragem.** `SAMPLE_SECONDS` define a pausa após a coleta de cada fonte (padrão 5). `MEMORY_ALERT_PERCENT` define o limiar inclusivo (padrão 85, aceito entre 0 exclusivo e 100 inclusivo). O percentual de um container usa o limite explícito de memória. Sem limite, o coletor publica o uso bruto e não calcula o alerta desse container.

## Validação e demonstração

Nos exemplos Linux, ative uma venv na raiz. No Windows, use o interpretador de `.venv\Scripts\python.exe` nos mesmos comandos Python.

```sh
python -m pip install -r services/catalog-service/requirements.txt -r services/recommendation-service/requirements.txt -r services/monitoring-service/requirements.txt
python -m pytest -q services/catalog-service/tests
python -m pytest -q services/recommendation-service/tests
python -m pytest -q benchmarks/test_benchmark_recommendations.py
python -m pytest -q services/monitoring-service/tests
(cd services/monitoring-service && python -m monitoring.concurrency)
sh monitor.sh
```

O script imprime CPU por núcleo, memória, disco, contagens e os cinco primeiros processos por CPU e por threads. Grava amostras com timestamp em `monitor.log` a cada ciclo. Encerre com Ctrl+C. `PYTHON` escolhe o interpretador, e `MONITOR_LOG` escolhe o arquivo. O script mede o SO em que for iniciado.

Para verificar a transição de saúde com o Compose ativo, use `docker compose stop recommendation`, aguarde aparecer `down` em `/events`, execute `docker compose start recommendation` e aguarde `up`. Para demonstrar alerta sem provocar esgotamento de RAM, inicie o monitor com um limiar abaixo do uso real: `MEMORY_ALERT_PERCENT=1 docker compose up -d monitoring` em shell POSIX. O valor altera o limiar e preserva a medição original. A recuperação do limiar no mesmo processo tem teste automatizado.

## Mapa de técnicas

Os fontes abaixo ficam em `services/monitoring-service/monitoring/`. Listas Python servem de vetores e de representação de respostas. Os nós, índices, colisões, travessias, ordenações e buscas da atividade têm implementação própria.

| Técnica | Arquivo e uso | Tempo e espaço |
| --- | --- | --- |
| Lista encadeada | `structures.py`, nós usados pela FIFO, pilha e buckets | Inserção nas pontas e remoção do início O(1), busca/remoção por valor O(n), espaço O(n). |
| Pilha | `structures.py`, travessia iterativa da árvore de alvos HTTP | Push/pop O(1), espaço O(n). |
| Fila | `structures.py` e `collector.py`, histórico ordenado e descarte mais antigo | Inserção/remoção O(1), espaço O(n) com retenção limitada. |
| Fila circular sincronizada | `structures.py`, `concurrency.py` e `collector.py`, transporte das três fontes com espera por cheio/vazio e esvaziamento ao fechar | O(1) por operação fora do tempo de espera, espaço O(capacidade). |
| Tabela hash | `structures.py` e `collector.py`, estados anteriores para detectar transições | Busca/remoção O(1) esperado, inserção O(1) amortizado, pior caso O(n), espaço O(n + buckets). |
| Árvore de busca | `structures.py` e `sources.py`, alvos HTTP percorridos em ordem de nome | Busca/inserção/remoção O(h), até O(n) se degenerada. Travessia O(n) com pilha O(h). |
| Insertion Sort | `algorithms.py` e `sources.py`, ordena containers pelo nome | O(n) no melhor caso, O(n²) médio/pior, auxiliar O(1). |
| Selection Sort | `algorithms.py` e `sources.py`, ordena a lista curta de sondagens, priorizando falhas e maior latência | O(n²), auxiliar O(1). |
| Merge Sort | `algorithms.py` e `sources.py`, ranking de processos por threads | O(n log n), auxiliar O(n). |
| Quick Sort | `algorithms.py` e `terminal.py`, ranking de processos por CPU | O(n log n) médio, O(n²) pior, pilha O(log n) por recursão na menor partição. |
| Busca sequencial | `algorithms.py` e `collector.py`, consulta de serviço por nome | O(n), auxiliar O(1). |
| Busca binária | `algorithms.py` e `collector.py`, consulta de evento no vetor ordenado por ID | Busca O(log n) e auxiliar O(1). Materializar o vetor da fila custa O(n) de tempo e espaço. |
| Race condition e correção | `concurrency.py`, uma barreira força duas ou mais threads a ler o mesmo contador antes de escrever. A versão protegida engloba leitura e escrita no lock | Com quatro threads e quatro incrementos, o resultado reproduzível é 1 sem proteção e 4 com proteção. |

---

## Métricas Reais de Rede (`monitoring/network.py`)

A quarta thread produtora (`network`) coleta métricas reais de rede mantendo separação estrita entre **sondas de rede (ICMP/TCP)**, **contadores de interface do SO (`psutil.net_io_counters`)** e **saúde HTTP das APIs (`services`)**. Quando qualquer fonte está indisponível por permissão, ausência de amostra anterior ou reinício de contador, o campo é publicado como `null` (**Sem leitura** no painel) — nunca como zero inventado.

### Origem, Fórmulas e Unidades

| Métrica | Origem Real | Fórmula | Unidade |
|---|---|---|---|
| **Latência atual** (`latency_current_ms`) | Último RTT válido da rajada de sondas (`ping` ICMP ou fallback `socket.create_connection` TCP) | $L_{\text{atual}} = \text{RTT}_k$ (`null` se a rajada atual não tiver respostas) | `ms` |
| **Latência média** (`latency_avg_ms`) | Janela deslizante (`Queue`, até 40 RTTs válidos) | $\bar{L} = \frac{1}{n}\sum_{i=1}^{n} L_i$ | `ms` |
| **Latência P95** (`latency_p95_ms`) | Janela deslizante ordenada via `merge_sort` próprio | Interpolação linear na posição $p = 0{,}95 \cdot (n - 1)$ sobre os RTTs ordenados | `ms` |
| **Jitter** (`jitter_ms`) | Diferenças consecutivas de RTT (exige $\ge 2$ medições válidas) | $J = \frac{1}{n-1}\sum_{i=2}^{n} \lvert L_i - L_{i-1} \rvert$ | `ms` |
| **Perda de pacotes** (`packet_loss_percent`) | Sondas reais enviadas vs respondidas na rajada (padrão 4 pacotes, alvo `NETWORK_PROBE_HOST=1.1.1.1`) | $\text{Perda} = \frac{\text{Enviados} - \text{Recebidos}}{\text{Enviados}} \times 100$ | `%` |
| **Vazão RX / TX** (`rx_bytes_per_sec`, `tx_bytes_per_sec`, `rx_mbps`, `tx_mbps`) | Delta entre duas leituras consecutivas de `psutil.net_io_counters()` em intervalo $\Delta t > 0$ (retorna `null` na 1ª amostra ou em reinício de contador) | $\text{B/s} = \frac{B_t - B_{t-1}}{\Delta t}$, $\text{Mbps} = \frac{\text{B/s} \times 8}{10^6}$ | `B/s` e `Mbps` |
| **Descartes e erros de interface** (`packets_dropped_in/out`, `errors_in/out`, `interval_*`) | Contadores cumulativos e deltas por ciclo de `psutil.net_io_counters()` | $\Delta C = C_t - C_{t-1}$ (`null` se $C_t < C_{t-1}$) | pacotes / erros |

### Evidência de Coleta Real e Interpretação Técnica

Amostra real coletada em **03/12/2026** via `NetworkSource(probe_host="1.1.1.1", probe_count=4)` (ICMP real em Windows 11):
- **Sonda ICMP:** `4/4` respostas, **`packet_loss_percent = 0.0%`**, **`latency_current_ms = 113.0 ms`**, **`latency_avg_ms = 114.25 ms`**, **`latency_p95_ms = 115.85 ms`**, **`jitter_ms = 1.333 ms`**.
- **Interpretação:** perda zero e jitter muito baixo (`1,333 ms`) indicam enlace estável sem congestionamento nem variação abrupta entre pacotes. A latência P95 (`115,85 ms`) está adequada para navegação web e APIs REST (< 150 ms). A ausência de `psutil` no Python global do host foi reportada fielmente como `interface_available: false` e campos de vazão/descartes em `null`.

### Limitações por Ambiente (Local, Docker e Nuvem/Render)

- **Execução local (Windows/Linux):** `ping` ICMP funciona nativamente; contadores de interface exigem `psutil` instalado (`.venv`).
- **Docker Compose:** a imagem `monitoring-service` inclui `iputils-ping` e `psutil`. Em Docker Desktop/WSL2, `psutil.net_io_counters()` mede as interfaces da VM Linux do Engine.
- **Hospedagem gratuita em nuvem (ex.: Render):**
  - O socket `/var/run/docker.sock` não existe: o coletor detecta a ausência (ou `ENABLE_DOCKER_MONITOR=false`), marca `containers` como indisponível e mantém `host`, `services` e `network` operando normalmente.
  - Se o container não tiver permissão para ICMP (`CAP_NET_RAW` / `ping_group_range`), o coletor alterna automaticamente para sondas reais de handshake **TCP** (`socket.create_connection` em `NETWORK_PROBE_TCP_PORT=443`), informa explicitamente `probe_method: "tcp_connect"` e mantém `packet_loss_percent` como `null` (**Sem leitura**), sem apresentar falhas de conexão TCP como perda real de pacotes ICMP.
  - Configure `CORS_ORIGINS` no `monitoring-service` e `NEXT_PUBLIC_MONITORING_API_URL` no frontend para apontar para a URL pública da nuvem.

### Como Demonstrar ao Professor

1. Com o ambiente ativo (`docker compose up --build -d --wait`), abra `http://localhost:5173/monitoramento#rede`.
2. Mostre os badges de disponibilidade separados (**Sondas ICMP/TCP** vs **Interface SO**) e a interpretação automática no topo da seção.
3. Aponte os 4 cards: **Latência (atual/média/P95)**, **Perda de pacotes e Jitter**, **Vazão RX/TX (Mbps e B/s)** e **Descartes/Erros de interface** (ressaltando a separação entre perda de sonda, erro de interface e falha HTTP).
4. Gere tráfego real (ex.: abrir `/laboratorio-de-desempenho` ou baixar uma página) e aguarde o ciclo de 5 s para observar a variação real de RX/TX e o histórico na tabela inferior.
5. Para comprovar resiliência sem Docker Socket (cenário Render), remova a montagem do socket ou defina `ENABLE_DOCKER_MONITOR=false`: o card de Containers exibirá **Sem leitura**, enquanto **Rede**, **Hardware** e **Serviços** permanecerão operacionais.
