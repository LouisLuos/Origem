# ORIGEM — Projeto Integrador de AED e Infraestrutura de Software · AV2

O ORIGEM é um marketplace de artesanato e economia criativa de Pernambuco. Na branch **`David`**, a entrega da AV2 permite investigar o que acontece quando o catálogo recebe carga ou o recomendador fica indisponível. Um coletor em Python mede o sistema operacional, os containers e as APIs. O painel reúne as leituras e o histórico de eventos. As estruturas de dados e os algoritmos de AED participam da coleta, da ordenação e da consulta dessas informações.

**Resultado da avaliação técnica:** na branch `David`, os **48 testes** locais passaram, as quatro imagens foram construídas e o teste de aceite confirmou a integração dos três níveis de monitoramento. [Última execução aprovada no GitHub Actions](https://github.com/LouisLuos/Origem/actions/runs/46177257298)

## Integrantes

- Luiz Henrique Souza
- Cauã dos Santos
- Pedro Vinícius
- Marcos Tavares
- Matheus de Freitas
- Vinicius Gabriel dos Santos
- Eduardo Henrique Albuquerque

## Documentação Completa do Projeto

- [AED e Concorrência no Domínio Comercial (Estoque e Pedidos)](docs/aed-estoque-pedidos.md)
- [Monitoramento de Infraestrutura e Métricas Reais de Rede](docs/monitoramento.md)
- [Arquitetura em Nuvem, 3 Cenários, Orçamento e Plano de Migração](docs/arquitetura-nuvem-e-custos.md)
- [Topologia de Rede, Fluxo do Domínio e Protocolos](docs/topologia-e-redes.md)
- [Roteiro de Apresentação Final (10 min + Perguntas)](docs/roteiro-apresentacao-final.md)
- [Blueprint de Deploy Gratuito no Render](render.yaml) · [Pipeline CI](.github/workflows/build-test.yml) · [Pipeline CD](.github/workflows/deploy.yml)
- [Arquitetura Distribuída e Benchmarks do Recomendador (FCCPD U2)](docs/fccpd-unidade-2/arquitetura-e-benchmark.md)

## Deploy em Produção (AWS)

A aplicação está publicada na AWS nos endereços abaixo:

- **Site:** https://13-58-106-84.sslip.io
- **Painel:** https://13-58-106-84.sslip.io/monitoramento

## Como executar e acessar

**Pré-requisitos:** Git, Docker Engine em modo Linux com Docker Compose v2 que aceite `--wait`, acesso à internet no primeiro build e portas locais **5173, 3001, 3002 e 3003** livres. No Windows, use o Docker Desktop com containers Linux. O Compose instala as dependências nas imagens e inicia o catálogo com o JSON versionado. Para executar também os testes no host, use Python 3.13.

```sh
git clone --branch David --single-branch https://github.com/LouisLuos/Origem.git
cd Origem
docker compose config --quiet
docker compose up --build -d --wait
docker compose ps
```

Com os quatro serviços em execução, abra o painel. Aguarde duas coletas para obter o primeiro percentual de CPU dos containers.

| O que acessar | Endereço local |
| --- | --- |
| Aplicação | [Vitrine do ORIGEM](http://localhost:5173) |
| Estoque e pedidos (AED + Threads) | [Painel comercial de estoque e pedidos](http://localhost:5173/estoque-e-pedidos) |
| Painel da AV2 | [Monitoramento de infraestrutura](http://localhost:5173/monitoramento) |
| API do catálogo e estoque | [Swagger](http://localhost:3001/docs) · [Health check](http://localhost:3001/api/v1/health) · [Estoque](http://localhost:3001/api/v1/estoque) |
| API do recomendador | [Swagger](http://localhost:3002/docs) · [Health check](http://localhost:3002/health) |
| API de monitoramento | [Swagger](http://localhost:3003/docs) · [Últimas amostras](http://localhost:3003/api/v1/monitoring/snapshot) · [Eventos](http://localhost:3003/api/v1/monitoring/events) |

## Arquitetura e escolhas tecnológicas

| Serviço | Responsabilidade e comunicação |
| --- | --- |
| **`frontend`** | Next.js, React e Tailwind CSS preservam a interface do marketplace. O Next encaminha as chamadas de catálogo. A página `/monitoramento` consulta a API do coletor pelo navegador a cada cinco segundos. |
| **`catalog`** | FastAPI fornece produtos, artesãos e cestas. Encaminha pedidos de recomendação e amostras do laboratório ao serviço `recommendation` por HTTP. |
| **`recommendation`** | FastAPI consulta o catálogo por HTTP e calcula recomendações. O laboratório pode distribuir o cálculo entre processos com `ProcessPoolExecutor`. |
| **`monitoring`** | Python permite usar as estruturas próprias no mesmo processo que coleta e publica as métricas. psutil lê o SO, HTTPX consulta o socket do Engine e os health checks, e FastAPI expõe os resultados e o contrato em Swagger. |

O Compose reproduz a rede, as portas e os limites de memória. Na rede interna, os serviços usam os nomes do Compose. No navegador, o painel acessa `localhost:3003`. O monitor usa um worker Uvicorn para manter uma única sequência de eventos em memória. [Manifesto do ambiente](compose.yaml) · [Diagrama, fontes das métricas e contrato da API](docs/monitoramento.md)

Para exibição na vitrine, nos destaques de mestres e nas páginas de detalhes, o catálogo utiliza **imagens ilustrativas geradas por IA** otimizadas localmente em WebP: peças em `frontend/public/media/produtos/` e cenas de ofício/ateliê dos artesãos (sem retratos sintéticos de pessoas reais) em `frontend/public/media/artesaos/`. Essas imagens são sinalizadas explicitamente como ilustrativas na interface (`Ilustrativa · IA` e legenda explicativa) e no texto alternativo (`imageAlt` / `photoAlt`), preservando fotos reais válidas quando disponíveis e mantendo `/media/peca.webp`, `/media/artesao.webp` e `/media/capa.webp` como fallbacks.

## O que observar no painel

| Nível | Métricas e interpretação |
| --- | --- |
| **Hardware e SO** | CPU por núcleo lógico, RAM, ocupação do disco, processos, threads visíveis e ranking por número de threads. No Docker Desktop, a origem é a VM Linux do Engine. O disco medido é o filesystem do arquivo do host montado como marcador. |
| **Containers** | Nome, estado, CPU, memória em uso e limite, reinícios e `OOMKilled`. O monitor combina duas amostras de CPU e lê o estado do Engine por container. Um uso de 100% de CPU equivale a um núcleo. |
| **Serviços** | Saúde HTTP do catálogo e do recomendador, código de resposta, latência da tentativa e uptime informado pela própria API. Quando a fonte não fornece um valor, o painel exibe **Sem leitura**. |

O limiar padrão de memória é **85%**. Para o host, o coletor usa a porcentagem de RAM medida. Para um container, calcula uso dividido pelo limite explícito. O histórico registra entrada em alerta (`high`), recuperação (`normal`), queda e retorno de serviço, mudança em `RestartCount` e observação de `State.OOMKilled`. Esse último campo identifica encerramento por falta de memória. O histórico retém os **256 eventos mais recentes** e reinicia com o monitor; transições inteiras entre coletas podem passar despercebidas. [Implementação das fontes](services/monitoring-service/monitoring/sources.py) · [Painel](frontend/src/views/Monitoring.tsx)

## AED aplicada ao monitoramento

| Estrutura própria | Uso no código |
| --- | --- |
| Lista encadeada | Nós com referências para início e fim sustentam a pilha, a fila e as cadeias de colisão da tabela hash. |
| Pilha | Guarda os ancestrais durante o percurso iterativo da árvore de alvos HTTP. |
| Fila | Preserva a ordem de chegada dos eventos e descarta o mais antigo ao atingir a capacidade do histórico. |
| Fila circular | Reutiliza oito posições de um vetor para transportar amostras das produtoras à consumidora. |
| Tabela hash | Guarda estados anteriores para detectar transições e associa contadores de CPU ao ID de cada container. |
| Árvore binária de busca | Organiza os alvos de sondagem pelo nome e permite percorrê-los em ordem. |

| Algoritmo próprio | Aplicação real |
| --- | --- |
| Insertion Sort | Ordena os containers pelo nome. |
| Selection Sort | Prioriza sondagens com falha e, dentro de cada grupo, maior latência. |
| Merge Sort | Ordena processos por número de threads antes de selecionar os cinco primeiros do painel. |
| Quick Sort | Ordena processos por CPU para o ranking do monitor de terminal, acessado por `monitor.sh`. |
| Busca sequencial | Localiza um serviço pelo nome no snapshot já ordenado por saúde e latência. |
| Busca binária | Localiza um evento pelo ID crescente em um vetor. A busca custa O(log n); copiar a fila para o vetor torna a consulta completa O(n). |

[Implementação das estruturas compartilhadas](services/origem_aed/structures.py) · [Ordenações e buscas](services/origem_aed/algorithms.py) · [Mapa de técnicas do monitoramento](docs/monitoramento.md#mapa-de-técnicas) · [Módulo comercial de estoque, pedidos e concorrência (AED)](docs/aed-estoque-pedidos.md)

### AED e concorrência no domínio comercial (`catalog-service`)

O pacote compartilhado `services/origem_aed/` também alimenta o módulo comercial de estoque e pedidos em [services/catalog-service/app/inventory.py](services/catalog-service/app/inventory.py) (em memória, sem alterar o banco remoto): `LinkedList` para o estoque vivo, `HashTable` por código do produto, `SearchTree` (BST) e `binary_search` para localização, `Queue` FIFO para recebimento de pedidos, `ordered_insert` para priorização da saída por prioridade do pedido, `Stack` com `desfazer` real e threads consumidoras (`threading.Thread` + `SyncBuffer`). Veja a documentação completa, contratos REST e benchmarks em 100/1.000/5.000 registros em [docs/aed-estoque-pedidos.md](docs/aed-estoque-pedidos.md) e execute `python benchmarks/benchmark_inventory_aed.py`.

## Concorrência e demonstração prática

Três threads produtoras coletam as fontes de hardware, containers e serviços de forma independente. Quando a fila circular está cheia, a produtora aguarda espaço em uma `Condition`. Quando está vazia, a consumidora aguarda uma amostra. Ao receber dados, a consumidora atualiza o snapshot e o histórico sob lock. [Buffer sincronizado](services/monitoring-service/monitoring/concurrency.py) · [Coletor](services/monitoring-service/monitoring/collector.py)

1. **Reproduza a condição de corrida** com `docker compose exec -T monitoring python -m monitoring.concurrency`. Uma barreira faz quatro threads lerem o mesmo contador antes da escrita. O resultado esperado é `{'esperado': 4, 'sem_lock': 1, 'com_lock': 4}`.
2. **Observe uma queda real** com `docker compose stop recommendation`. Aguarde **Indisponível** no painel e o evento `down`. Execute `docker compose start recommendation` e aguarde `up`, HTTP 200 e o uptime da nova execução.
3. **Demonstre o alerta sem esgotar RAM.** No PowerShell, defina `$env:MEMORY_ALERT_PERCENT = '1'` e execute `docker compose up -d --wait monitoring`. Com uso real de pelo menos 1%, o painel registra o alerta. Para restaurar o padrão, execute `Remove-Item Env:MEMORY_ALERT_PERCENT` e repita o comando do Compose. A recriação do monitor inicia um novo histórico.

## Testes, aceite e integração contínua

Com o Compose ativo, execute o teste de aceite na raiz do clone. Ele usa a biblioteca padrão do Python e verifica o host, os quatro containers, as duas APIs, o frontend e o histórico de eventos. Use `python3` no Linux ou `py -3.13` no Windows.

```sh
python3 services/monitoring-service/tests/smoke_compose.py
```

**48 testes aprovados na revisão atual:** 36 de AED e monitoramento, 5 de catálogo, 2 de recomendação e 5 de benchmark. O teste de aceite do Compose é uma verificação adicional. Para repetir as quatro suítes, prepare um ambiente virtual na raiz:

```sh
# Linux
python3.13 -m venv .venv
. .venv/bin/activate
```

```powershell
# Windows PowerShell
py -3.13 -m venv .venv
.\.venv\Scripts\Activate.ps1
```

Com a venv ativa, os comandos a seguir funcionam nos dois ambientes:

```sh
python -m pip install -r services/catalog-service/requirements.txt -r services/recommendation-service/requirements.txt -r services/monitoring-service/requirements.txt
python -m pytest -q services/catalog-service/tests
python -m pytest -q services/recommendation-service/tests
python -m pytest -q benchmarks/test_benchmark_recommendations.py
python -m pytest -q services/monitoring-service/tests
```

No GitHub Actions, o job **testes** executa essas suítes. O job **compose** valida o manifesto, constrói as imagens, inicia os quatro serviços, roda o teste de aceite e encerra o ambiente. Ambos passaram no push da revisão indicada. [Workflow](.github/workflows/build-test.yml) · [Execução bem-sucedida](https://github.com/LouisLuos/Origem/actions/runs/46176457964)

Ao terminar a avaliação local, execute `docker compose down` na raiz do clone.

## Histórico da FCCPD e laboratório de desempenho

- **Unidade 1.** A revisão `da3fdca` em Spring Boot demonstrou controle de estoque com lock pessimista e notificações assíncronas. [Código e evidências da Unidade 1](https://github.com/LouisLuos/Origem/tree/da3fdca9e12f6f66b416cd86a61dcdc3938ef8cc)
- **Unidade 2.** A branch `feat/fccpd-u2-fastapi` substituiu o backend Express/Prisma da linha anterior por catálogo e recomendador em Python/FastAPI. Implementou comunicação HTTP real e recomendações da HU-24 por similaridade de cosseno e coocorrência, em modos sequencial e paralelo. O catálogo também admite PostgreSQL em modo de leitura quando configurado. [Branch da Unidade 2](https://github.com/LouisLuos/Origem/tree/feat/fccpd-u2-fastapi) · [Arquitetura, metodologia e resultados](docs/fccpd-unidade-2/arquitetura-e-benchmark.md) · [Guia de apresentação da FCCPD](docs/fccpd-unidade-2/GUIA-APRESENTACAO.md)

Para gerar carga durante a AV2, abra o laboratório com o Compose ativo. Selecione **Sintético · 500 produtos**, escolha **4 workers** e execute a comparação. As 12 chamadas alternam os modos sequencial e paralelo, com aquecimento e cinco medições por modo. Confira os digests em **Resultados equivalentes** e acompanhe o container do recomendador no painel. [Laboratório de desempenho](http://localhost:5173/laboratorio-de-desempenho)

Para reproduzir a bateria completa com a venv ativa e as APIs em execução, use `python benchmarks/benchmark_recommendations.py --with-http --repeats 5 --warmups 1`. Os arquivos históricos incluem resultados em JSON/CSV, tempos de comunicação HTTP e o log das chamadas entre os serviços. [Resultados versionados](benchmarks/results/)
