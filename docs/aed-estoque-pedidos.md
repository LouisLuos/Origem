# AED e Concorrência no Domínio Comercial — Estoque e Pedidos (ORIGEM)

Este documento descreve o módulo comercial de **estoque, pedidos e processamento concorrente** integrado ao `catalog-service` (`services/catalog-service/app/inventory.py`), reaproveitando o pacote compartilhado `services/origem_aed/` (extraído sem duplicação a partir de `structures.py`, `algorithms.py` e `concurrency.py` do `monitoring-service`).

> **Modelo de persistência (aviso explícito):** para fins acadêmicos e demonstrativos, o estado de estoque, pedidos e pilha de histórico é mantido **em memória** durante o ciclo de vida do processo do `catalog-service`, sendo inicializado no startup a partir do catálogo ativo (`catalogo.json` e, quando configurado, PostgreSQL em modo `BEGIN READ ONLY`). **Nenhuma escrita é realizada no banco de dados remoto e o schema não foi alterado.** Portanto, este módulo não substitui persistência transacional definitiva em produção.

---

## 1. Modelagem das Entidades

| Entidade | Arquivo | Campos Principais | Papel no Domínio |
|---|---|---|---|
| `ProdutoEstoque` | `services/catalog-service/app/inventory.py` | `codigo`, `nome`, `artesao`, `polo`, `tecnica`, `preco`, `quantidade`, `ativo` | Representa cada peça artesanal e seu saldo disponível no estoque. |
| `PedidoComercial` | `services/catalog-service/app/inventory.py` | `id`, `codigo_produto`, `quantidade`, `prioridade` (`1` urgente, `2` expressa, `3` padrão), `cliente`, `status` (`enfileirado`, `concluido`, `rejeitado_estoque`, `cancelado`), `sequencia`, `criado_em`, `processado_em`, `motivo` | Representa uma requisição comercial de compra/baixa de peça artesanal. Como o ORIGEM comercializa artesanato durável (cerâmica, xilogravura, renda, couro), a priorização de saída utiliza a **prioridade do pedido** com desempate FIFO (`sequencia`), sem forçar datas de validade artificiais. |
| `OperacaoHistorico` | `services/catalog-service/app/inventory.py` | `id`, `tipo` (`cadastro_produto`, `remocao_produto`, `entrada_estoque`, `saida_estoque`, `pedido_concluido`), `codigo_produto`, `quantidade`, `pedido_id`, `snapshot_anterior`, `descricao`, `timestamp` | Registro empilhado em LIFO que permite reverter (`desfazer`) a última operação elegível com segurança. |

---

## 2. Diagrama das Estruturas e Fluxo Concorrente

```mermaid
flowchart LR
    UI["Frontend /estoque-e-pedidos<br/>ou Cliente HTTP"] --> API["FastAPI catalog-service (:3001)"]

    subgraph Estoque["Índices Sincronizados sob threading.Lock"]
        LL["LinkedList<br/>(Estoque vivo)"]
        HT["HashTable<br/>(Índice por código)"]
        BST["SearchTree (BST)<br/>(Localização e ordem)"]
        VEC["Vetor Ordenado<br/>+ binary_search"]
        ST["Stack (LIFO)<br/>(Histórico + Desfazer)"]
    end

    subgraph Pedidos["Fluxo Concorrente Produtor-Consumidor"]
        FIFO["Queue (FIFO)<br/>Ordem exata de recebimento"]
        PRIO["Lista de Saída Priorizada<br/>ordered_insert por (prioridade, sequencia)"]
        BUF["SyncBuffer (CircularQueue + Condition)<br/>Canal sincronizado"]
        W1["Thread Consumidora 1"]
        W2["Thread Consumidora 2"]
    end

    API -->|"Entrada / Saída / Cadastro / Remoção"| Estoque
    API -->|"POST /pedidos"| FIFO
    API -->|"POST /pedidos"| PRIO
    API -->|"put(pedido_id)"| BUF
    BUF -->|"get()"| W1
    BUF -->|"get()"| W2
    W1 -->|"pop(0) + baixa atômica sob Lock"| Estoque
    W2 -->|"pop(0) + baixa atômica sob Lock"| Estoque
    API -->|"POST /estoque/desfazer"| ST
```

---

## 3. Justificativa das Estruturas e Análise de Complexidade

Todas as estruturas próprias residem em `services/origem_aed/` e são reutilizadas simultaneamente pelo `catalog-service` e pelo `monitoring-service`:

| Estrutura / Algoritmo | Origem (`origem_aed`) | Uso no Domínio Comercial | Justificativa | Complexidade Temporal | Complexidade Espacial |
|---|---|---|---|---|---|
| **Lista Encadeada (`LinkedList`)** | `structures.py` | Armazenamento principal do estoque (`_estoque_lista`) e registro de pedidos (`_pedidos_lista`) | Inserção nas pontas em tempo constante e remoção dinâmica sem realocação de vetor. | `append`/`prepend`/`pop_front`: $O(1)$; `remove`: $O(n)$ | $O(n)$ |
| **Tabela Hash (`HashTable`)** | `structures.py` | Índice principal de estoque por `codigo` (`_indice_hash`) e de pedidos por `id` (`_pedidos_hash`) | Consulta direta por código de peça com encadeamento separado e rehash automático acima de 75%. | `get`/`remove`: $O(1)$ esperado, $O(n)$ pior caso; `set`: $O(1)$ amortizado | $O(n + B)$ |
| **Árvore Binária de Busca (`SearchTree`)** | `structures.py` | Localização de produtos por código e listagem ordenada (`GET /api/v1/estoque?ordenado=true`) | Mantém ordenação dinâmica por código com travessia iterativa em ordem (usando `Stack`). | `get`/`set`/`remove`: $O(h)$ (médio $O(\log n)$, pior $O(n)$); `items`: $O(n)$ | $O(n)$ (pilha $O(h)$) |
| **Busca Binária (`binary_search`)** | `algorithms.py` | Consulta por código sobre o vetor ordenado `_vetor_ordenado` (`?metodo=binaria`) | Permite comparar empiricamente $O(\log n)$ sobre vetor contíguo frente a Hash e BST. | $O(\log n)$ na busca; manutenção via `ordered_insert`: $O(n)$ | $O(1)$ auxiliar ($O(n)$ vetor) |
| **Fila FIFO (`Queue`)** | `structures.py` | Fila de recebimento de pedidos (`_fila_recebimento`) | Garante rastreabilidade fiel da ordem cronológica de chegada das requisições. | `put`/`get`: $O(1)$ | $O(m)$ |
| **Inserção Ordenada (`ordered_insert`)** | `algorithms.py` | Priorização da saída de estoque (`_fila_saida_priorizada`) pela chave `(prioridade, sequencia)` | Separa explicitamente a ordem de chegada (FIFO) da ordem de atendimento prioritário, preservando estabilidade FIFO em prioridades iguais. | $O(k)$ por inserção ($O(k^2)$ para $k$ itens) | $O(1)$ auxiliar |
| **Pilha (`Stack`)** | `structures.py` | Histórico LIFO de operações (`_historico`) com reversão (`desfazer_ultima_operacao`) | Semântica LIFO natural para desfazer da operação mais recente para a mais antiga. | `push`/`pop`/`peek`: $O(1)$ | $O(h_{\text{ops}})$ |
| **Buffer Circular Sincronizado (`SyncBuffer`)** | `concurrency.py` | Canal produtor-consumidor entre requisições/produtores e threads consumidoras (`order-worker-*`) | Limita pressão em memória com `CircularQueue` e bloqueio cooperativo via `threading.Condition`. | $O(1)$ fora do tempo de espera | $O(C)$ |

---

## 4. Concorrência e Sincronização

1. **Threads reais:** no `lifespan` do `catalog-service`, `inventory_manager.start()` cria threads OS reais (`threading.Thread`, padrão 2 consumidoras `order-worker-1` e `order-worker-2`). No encerramento da aplicação, `inventory_manager.close()` fecha o `SyncBuffer` e executa `join()` em todas as threads.
2. **Separação explícita entre FIFO e Priorização:**
   - Todo pedido recebido entra na **`Queue` FIFO** (`_fila_recebimento`) para registrar a ordem de chegada.
   - Em paralelo, entra na **lista priorizada** (`_fila_saida_priorizada`) via `ordered_insert(..., key=(prioridade, sequencia))`.
   - O sinal é enviado pelo **`SyncBuffer`** (`CircularQueue` + `threading.Condition`).
   - Cada thread consumidora acorda via `SyncBuffer.get()`, adquire `threading.Lock`, retira o pedido mais prioritário (`pop(0)`), consulta o saldo na `HashTable` e efetua a baixa atômica somente se `produto.quantidade >= pedido.quantidade`. Caso contrário, marca `rejeitado_estoque`, prevenindo saldo negativo e *overselling*.
3. **Desfazer seguro sob concorrência:** `desfazer_ultima_operacao()` executa inteiramente sob `self._lock`. Antes de desempilhar uma `entrada_estoque`, valida se o saldo atual suporta a reversão sem ficar negativo; em caso de conflito (ex.: saldo já consumido por pedido posterior), retorna HTTP `409 Conflict` preservando a integridade da pilha e do estoque.
4. **Invariante de sincronização de índices:** qualquer mutação (cadastro, remoção, entrada, saída, pedido concluído ou desfazer) ocorre sob `self._lock` mantendo `LinkedList`, `HashTable`, `SearchTree` e `_vetor_ordenado` estritamente sincronizados.

---

## 5. Contratos da API e Exemplos de Uso

Todos os endpoints estão documentados automaticamente em `http://localhost:3001/docs` (tag **Estoque e Pedidos (AED)**) e acessíveis pelo frontend via proxy `/api/v1/*`:

| Método | Endpoint | Descrição |
|---|---|---|
| `GET` | `/api/v1/estoque?ordenado=false` | Lista estoque via `LinkedList` (ou em ordem de código pela `SearchTree` com `ordenado=true`). |
| `POST` | `/api/v1/estoque/produtos` | Cadastra peça sincronizando todas as 4 estruturas e empilha no histórico. |
| `DELETE` | `/api/v1/estoque/produtos/{codigo}` | Remove peça de todas as estruturas e empilha snapshot para desfazer. |
| `POST` | `/api/v1/estoque/{codigo}/entrada` | Registra entrada de estoque (`+quantidade`). |
| `POST` | `/api/v1/estoque/{codigo}/saida` | Registra saída de estoque (`-quantidade`); retorna `409` se saldo insuficiente. |
| `GET` | `/api/v1/estoque/busca/{codigo}?metodo=hash\|bst\|binaria` | Localiza peça usando a estrutura escolhida, retornando complexidade e tempo em µs. |
| `POST` | `/api/v1/pedidos` | Cria pedido (`prioridade`: `1`, `2` ou `3`), enfileira em FIFO + lista priorizada e processa via threads. |
| `POST` | `/api/v1/pedidos/simulacao-concorrente` | Dispara N threads produtoras simultâneas via `Barrier` disputando a mesma peça. |
| `GET` | `/api/v1/pedidos` | Lista pedidos, fila FIFO de recebimento e fila priorizada pendente. |
| `GET` | `/api/v1/pedidos/{pedido_id}` | Consulta estado de um pedido específico. |
| `GET` | `/api/v1/estoque/historico` | Lista a pilha LIFO de operações (topo primeiro). |
| `POST` | `/api/v1/estoque/desfazer` | Desfaz a última operação elegível da pilha sob `Lock`. |

### Exemplos rápidos (`curl`)

```sh
# Buscar produto p01 via Tabela Hash, BST e Busca Binária
curl "http://localhost:3001/api/v1/estoque/busca/p01?metodo=hash"
curl "http://localhost:3001/api/v1/estoque/busca/p01?metodo=bst"
curl "http://localhost:3001/api/v1/estoque/busca/p01?metodo=binaria"

# Criar pedido prioritário (prioridade 1 = urgente)
curl -X POST http://localhost:3001/api/v1/pedidos \
  -H "Content-Type: application/json" \
  -d '{"codigoProduto":"p01","quantidade":1,"prioridade":1,"cliente":"Maria"}'

# Disparar 10 threads concorrentes disputando p01
curl -X POST http://localhost:3001/api/v1/pedidos/simulacao-concorrente \
  -H "Content-Type: application/json" \
  -d '{"codigoProduto":"p01","totalRequisicoes":10,"quantidadePorPedido":1}'

# Desfazer a última operação da pilha
curl -X POST http://localhost:3001/api/v1/estoque/desfazer
```

### Integração programática em Python

```python
from app.inventory import InventoryOrderManager

manager = InventoryOrderManager(worker_count=2)
manager.cadastrar_produto("p99", "Quartinha de barro", "Mestre João", "Caruaru", "Cerâmica", 85.0, 4)
manager.start()
try:
    pedido = manager.criar_pedido("p99", quantidade=1, prioridade=1, cliente="Ana")
    busca = manager.buscar_produto("p99", metodo="bst")
    desfeito = manager.desfazer_ultima_operacao()
finally:
    manager.close()
```

---

## 6. Resultados Reais dos Testes e Benchmarks

### 6.1 Suíte de Testes (`services/catalog-service/tests/test_inventory_aed.py`)

Executada em **03/12/2026** com Python 3.14.7 (`python services/catalog-service/tests/test_inventory_aed.py`):

- **8 testes de domínio, estruturas e concorrência executados e aprovados:**
  1. `test_estruturas_vazias_e_operacoes_basicas`
  2. `test_insercao_remocao_consulta_e_consistencia_indices`
  3. `test_entradas_saidas_estoque_insuficiente_e_pilha_desfazer`
  4. `test_conflito_desfazer_entrada_ja_consumida`
  5. `test_fila_fifo_vs_insercao_ordenada_prioridades_e_empates`
  6. `test_colisoes_tabela_hash_codigos_produto`
  7. `test_concorrencia_real_pedidos_disputando_mesmo_estoque` (20 threads disputando 5 unidades → 5 concluídos, 15 rejeitados, saldo final 0, seguido de 5 threads desfazendo concorrentemente → saldo restaurado para 5)
  8. `test_pedido_inexistente`
- **Observação:** `test_endpoints_comerciais_fastapi` requer `fastapi`/`httpx`/`pytest` instalados na `.venv` ou no CI do GitHub Actions (não instalados no Python global deste host).

### 6.2 Benchmark Sintético (`benchmarks/benchmark_inventory_aed.py`)

- **Metodologia:** geração determinística (`seed=42`, códigos embaralhados para evitar degeneração trivial da BST) nos volumes **100, 1.000 e 5.000** produtos; **3 repetições** por volume reportando a **mediana** com `time.perf_counter()`; **500 consultas** aleatórias por método (`hash`, `bst`, `binaria`); inserção ordenada de $N$ pedidos com prioridades 1–3; disputa concorrente com 20 threads produtoras e 4 consumidoras.
- **Ambiente:** Windows 11, Python 3.14.7. Arquivo bruto salvo em [benchmarks/results/inventory_aed_benchmark.json](../benchmarks/results/inventory_aed_benchmark.json).

| Volume (N) | Carga + 4 Índices (ms) | Hash 500x (ms) | BST 500x (ms) | Binária 500x (ms) | Inserção Ordenada N pedidos (ms) | 20 Threads Concorrentes (ms) |
|---:|---:|---:|---:|---:|---:|---:|
| **100** | 0,614 | 1,475 | 1,518 | 1,765 | 0,159 | 2,301 |
| **1.000** | 26,648 | 1,626 | 1,724 | 2,251 | 14,577 | 2,277 |
| **5.000** | 601,925 | 1,703 | 1,885 | 2,373 | 377,204 | 2,532 |

**Interpretação técnica:**
- `HashTable` manteve tempo praticamente constante (`1,475 ms → 1,703 ms`) ao crescer 50× o catálogo, coerente com $O(1)$ esperado.
- `SearchTree` (`1,518 ms → 1,885 ms`) e `binary_search` (`1,765 ms → 2,373 ms`) cresceram suavemente de forma logarítmica ($O(\log n)$).
- `ordered_insert` para $N$ pedidos (`0,159 ms → 14,577 ms → 377,204 ms`) exibiu crescimento quadrático esperado ($O(n^2)$ acumulado, ~25× de 1.000 para 5.000), que também domina a carga inicial do vetor ordenado.

---

## 7. Limitações Conhecidas

1. **Persistência em memória:** reiniciar o container `catalog` recarrega os saldos iniciais do catálogo e zera pedidos/histórico.
2. **BST não balanceada:** `SearchTree` não aplica rotações AVL/Rubro-Negra; inserções em ordem estritamente crescente degradam buscas para $O(n)$.
3. **Inserção ordenada $O(n)$:** adequada para demonstração de priorização por inserção ordenada em filas pequenas/médias; em alta escala, uma heap binária reduziria para $O(\log n)$.
4. **Processo único Uvicorn:** manter um worker Uvicorn no `catalog-service` (como configurado no `Dockerfile`) assegura estado compartilhado único em memória entre requisições e threads consumidoras.

---

## 8. Roteiro Objetivo de Demonstração na Apresentação

1. Acesse `http://localhost:5173/estoque-e-pedidos` (ou `http://localhost:3001/docs`).
2. **Lista Encadeada vs BST:** alterne o botão *"Alternar para Ordem da BST"* na tabela de estoque e realize uma entrada `+1` e uma saída `-1`.
3. **Hash vs BST vs Busca Binária:** pesquise `p01` nos três métodos e compare complexidade e tempo real em µs.
4. **Concorrência sem overselling:** clique em *"Simular 10 threads concorrentes"* sobre `p01` (saldo 5) e mostre **5 concluídos, 5 rejeitados e estoque final = 0**.
5. **Pilha e Desfazer:** clique em *"Desfazer última"* e mostre o estorno imediato do pedido concluído e a restauração do saldo no estoque.
6. **Benchmarks (100 / 1.000 / 5.000):** execute `python benchmarks/benchmark_inventory_aed.py` no terminal para comprovar o comportamento assintótico ao vivo.

