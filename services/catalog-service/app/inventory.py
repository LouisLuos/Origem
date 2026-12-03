"""Módulo comercial de estoque, pedidos e concorrência (Frente A — ORIGEM).

Reaproveita integralmente o pacote compartilhado `origem_aed` (LinkedList, Queue,
CircularQueue, Stack, HashTable, SearchTree, ordered_insert, binary_search e SyncBuffer)
no fluxo real de gerenciamento de estoque e processamento concorrente de pedidos.

Modelo de persistência:
    Estado mantido em memória durante o ciclo de vida do processo do catalog-service,
    inicializado a partir do catálogo ativo (catalogo.json / PostgreSQL somente leitura).
    Não altera o schema nem realiza escritas no banco remoto.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
import sys
from threading import Barrier, Event, Lock, Thread
import time
from typing import Any, Iterable, Literal

try:
    from origem_aed import (
        BufferClosed,
        HashTable,
        LinkedList,
        Queue,
        SearchTree,
        Stack,
        SyncBuffer,
        binary_search,
        ordered_insert,
    )
except ModuleNotFoundError:
    _services_dir = str(Path(__file__).resolve().parents[2])
    if _services_dir not in sys.path:
        sys.path.insert(0, _services_dir)
    from origem_aed import (
        BufferClosed,
        HashTable,
        LinkedList,
        Queue,
        SearchTree,
        Stack,
        SyncBuffer,
        binary_search,
        ordered_insert,
    )


PERSISTENCIA_MODELO = (
    "Em memória (acadêmico/demonstrativo): inicializado a partir do catálogo "
    "ativo sem alterar o banco de dados remoto."
)

COMPLEXIDADES_BUSCA: dict[str, tuple[str, str]] = {
    "hash": ("O(1) esperado / O(n) pior caso", "O(n + buckets)"),
    "bst": ("O(h) médio O(log n) / O(n) pior caso", "O(n)"),
    "binaria": ("O(log n)", "O(1) auxiliar sobre vetor ordenado O(n)"),
}


class InventoryError(Exception):
    """Erro base de regra de negócio do estoque e pedidos."""


class ProductNotFoundError(InventoryError):
    """Produto não localizado no estoque."""


class DuplicateProductError(InventoryError):
    """Código de produto já cadastrado."""


class InsufficientStockError(InventoryError):
    """Quantidade solicitada excede o saldo disponível."""


class EmptyHistoryError(InventoryError):
    """Pilha de histórico vazia; não há operação para desfazer."""


class UndoConflictError(InventoryError):
    """Não é seguro desfazer a operação sem violar a consistência do estoque."""


class OrderNotFoundError(InventoryError):
    """Pedido não localizado."""


@dataclass
class ProdutoEstoque:
    codigo: str
    nome: str
    artesao: str
    polo: str
    tecnica: str
    preco: float
    quantidade: int
    ativo: bool = True

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class PedidoComercial:
    id: str
    codigo_produto: str
    quantidade: int
    prioridade: int  # 1 = urgente/alta, 2 = expressa/média, 3 = padrão/baixa
    cliente: str
    status: Literal["enfileirado", "concluido", "rejeitado_estoque", "cancelado"]
    sequencia: int
    criado_em: str
    processado_em: str | None = None
    motivo: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class OperacaoHistorico:
    id: int
    tipo: Literal[
        "cadastro_produto",
        "remocao_produto",
        "entrada_estoque",
        "saida_estoque",
        "pedido_concluido",
    ]
    codigo_produto: str
    quantidade: int
    descricao: str
    timestamp: str
    pedido_id: str | None = None
    snapshot_anterior: dict[str, Any] | None = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class InventoryOrderManager:
    """Gerenciador thread-safe de estoque e pedidos baseado nas estruturas próprias de AED."""

    def __init__(self, worker_count: int = 2, buffer_capacity: int = 64) -> None:
        if worker_count < 1:
            raise ValueError("worker_count deve ser >= 1")
        self._lock = Lock()
        self._worker_count = worker_count
        self._buffer_capacity = buffer_capacity
        self._buffer = SyncBuffer(buffer_capacity)
        self._workers: list[Thread] = []
        self._running = False

        # Estruturas próprias do domínio de estoque (mantidas 100% sincronizadas sob _lock)
        self._estoque_lista = LinkedList()
        self._indice_hash = HashTable()
        self._arvore_produtos = SearchTree()
        self._vetor_ordenado: list[ProdutoEstoque] = []

        # Estruturas distintas para pedidos:
        # 1) Fila FIFO de recebimento (ordem exata de chegada)
        self._fila_recebimento = Queue()
        # 2) Lista priorizada de saída de estoque via inserção ordenada por (prioridade, sequencia)
        self._fila_saida_priorizada: list[PedidoComercial] = []

        # Registro de pedidos para consulta rápida e listagem
        self._pedidos_hash = HashTable()
        self._pedidos_lista = LinkedList()
        self._order_events: dict[str, Event] = {}
        self._pedido_seq = 0

        # Pilha LIFO de histórico para desfazer operações
        self._historico = Stack()
        self._op_seq = 0

    def start(self) -> None:
        with self._lock:
            if self._running:
                return
            self._buffer = SyncBuffer(self._buffer_capacity)
            self._running = True
            self._workers = [
                Thread(
                    target=self._worker_loop,
                    name=f"order-worker-{i + 1}",
                    daemon=True,
                )
                for i in range(self._worker_count)
            ]
        for worker in self._workers:
            worker.start()

    def close(self) -> None:
        with self._lock:
            if not self._running:
                return
            self._running = False
            workers = list(self._workers)
        self._buffer.close()
        for worker in workers:
            worker.join(timeout=5.0)
        with self._lock:
            self._workers = []

    def carregar_catalogo(self, produtos: Iterable[Any]) -> int:
        """Inicializa as estruturas em memória a partir dos produtos do catálogo."""
        count = 0
        with self._lock:
            self._estoque_lista = LinkedList()
            self._indice_hash = HashTable()
            self._arvore_produtos = SearchTree()
            self._vetor_ordenado = []
            for raw in produtos:
                if isinstance(raw, ProdutoEstoque):
                    item = raw
                elif isinstance(raw, dict):
                    item = ProdutoEstoque(
                        codigo=str(raw.get("codigo") or raw["id"]),
                        nome=str(raw.get("nome") or raw.get("title") or ""),
                        artesao=str(raw.get("artesao") or raw.get("artisan") or ""),
                        polo=str(raw.get("polo") or raw.get("hub") or ""),
                        tecnica=str(raw.get("tecnica") or raw.get("technique") or ""),
                        preco=float(raw.get("preco") if "preco" in raw else raw.get("price", 0.0)),
                        quantidade=max(
                            0,
                            int(
                                raw.get("quantidade")
                                if "quantidade" in raw
                                else (
                                    raw.get("stock")
                                    if "stock" in raw
                                    else raw.get("estoque", 0)
                                )
                            ),
                        ),
                        ativo=bool(raw.get("ativo", raw.get("active", True))),
                    )
                else:
                    item = ProdutoEstoque(
                        codigo=str(raw.id),
                        nome=str(raw.title),
                        artesao=str(raw.artisan),
                        polo=str(raw.hub),
                        tecnica=str(raw.technique),
                        preco=float(raw.price),
                        quantidade=max(0, int(raw.stock)),
                        ativo=bool(getattr(raw, "active", True)),
                    )
                if self._indice_hash.get(item.codigo) is not None:
                    continue
                self._inserir_indices_locked(item)
                count += 1
        return count

    def _inserir_indices_locked(self, item: ProdutoEstoque) -> None:
        self._estoque_lista.append(item)
        self._indice_hash.set(item.codigo, item)
        self._arvore_produtos.set(item.codigo, item)
        ordered_insert(self._vetor_ordenado, item, key=lambda p: p.codigo)

    def _remover_indices_locked(self, item: ProdutoEstoque) -> None:
        self._estoque_lista.remove(item)
        self._indice_hash.remove(item.codigo)
        self._arvore_produtos.remove(item.codigo)
        idx = binary_search(self._vetor_ordenado, item.codigo, key=lambda p: p.codigo)
        if idx >= 0:
            self._vetor_ordenado.pop(idx)

    def _registrar_operacao_locked(
        self,
        tipo: Literal[
            "cadastro_produto",
            "remocao_produto",
            "entrada_estoque",
            "saida_estoque",
            "pedido_concluido",
        ],
        codigo_produto: str,
        quantidade: int,
        descricao: str,
        pedido_id: str | None = None,
        snapshot_anterior: dict[str, Any] | None = None,
    ) -> OperacaoHistorico:
        self._op_seq += 1
        op = OperacaoHistorico(
            id=self._op_seq,
            tipo=tipo,
            codigo_produto=codigo_produto,
            quantidade=quantidade,
            descricao=descricao,
            timestamp=_now_iso(),
            pedido_id=pedido_id,
            snapshot_anterior=snapshot_anterior,
        )
        self._historico.push(op)
        return op

    def listar_estoque(self) -> list[dict[str, Any]]:
        with self._lock:
            return [item.to_dict() for item in self._estoque_lista]

    def listar_estoque_ordenado_bst(self) -> list[dict[str, Any]]:
        with self._lock:
            return [item.to_dict() for _, item in self._arvore_produtos.items()]

    def cadastrar_produto(
        self,
        codigo: str,
        nome: str,
        artesao: str,
        polo: str,
        tecnica: str,
        preco: float,
        quantidade: int,
    ) -> dict[str, Any]:
        codigo = codigo.strip()
        if not codigo:
            raise ValueError("Código do produto é obrigatório.")
        if quantidade < 0:
            raise ValueError("Quantidade inicial não pode ser negativa.")
        if preco < 0:
            raise ValueError("Preço não pode ser negativo.")
        with self._lock:
            if self._indice_hash.get(codigo) is not None:
                raise DuplicateProductError(f"Produto '{codigo}' já cadastrado no estoque.")
            item = ProdutoEstoque(
                codigo=codigo,
                nome=nome.strip(),
                artesao=artesao.strip(),
                polo=polo.strip(),
                tecnica=tecnica.strip(),
                preco=float(preco),
                quantidade=int(quantidade),
                ativo=True,
            )
            self._inserir_indices_locked(item)
            self._registrar_operacao_locked(
                tipo="cadastro_produto",
                codigo_produto=codigo,
                quantidade=item.quantidade,
                descricao=f"Cadastro da peça '{item.nome}' ({codigo}) com saldo {item.quantidade}",
            )
            return item.to_dict()

    def remover_produto(self, codigo: str) -> dict[str, Any]:
        with self._lock:
            item = self._indice_hash.get(codigo)
            if item is None:
                raise ProductNotFoundError(f"Produto '{codigo}' não encontrado no estoque.")
            snapshot = item.to_dict()
            self._remover_indices_locked(item)
            self._registrar_operacao_locked(
                tipo="remocao_produto",
                codigo_produto=codigo,
                quantidade=item.quantidade,
                descricao=f"Remoção da peça '{item.nome}' ({codigo}) do estoque",
                snapshot_anterior=snapshot,
            )
            return snapshot

    def registrar_entrada(
        self, codigo: str, quantidade: int, motivo: str | None = None
    ) -> dict[str, Any]:
        if quantidade <= 0:
            raise ValueError("Quantidade de entrada deve ser maior que zero.")
        with self._lock:
            item = self._indice_hash.get(codigo)
            if item is None:
                raise ProductNotFoundError(f"Produto '{codigo}' não encontrado no estoque.")
            item.quantidade += quantidade
            detalhe = f" ({motivo})" if motivo else ""
            self._registrar_operacao_locked(
                tipo="entrada_estoque",
                codigo_produto=codigo,
                quantidade=quantidade,
                descricao=f"Entrada de +{quantidade} un. em '{item.nome}'{detalhe}",
            )
            return item.to_dict()

    def registrar_saida(
        self, codigo: str, quantidade: int, motivo: str | None = None
    ) -> dict[str, Any]:
        if quantidade <= 0:
            raise ValueError("Quantidade de saída deve ser maior que zero.")
        with self._lock:
            item = self._indice_hash.get(codigo)
            if item is None:
                raise ProductNotFoundError(f"Produto '{codigo}' não encontrado no estoque.")
            if item.quantidade < quantidade:
                raise InsufficientStockError(
                    f"Estoque insuficiente para '{codigo}': disponível={item.quantidade}, solicitado={quantidade}."
                )
            item.quantidade -= quantidade
            detalhe = f" ({motivo})" if motivo else ""
            self._registrar_operacao_locked(
                tipo="saida_estoque",
                codigo_produto=codigo,
                quantidade=quantidade,
                descricao=f"Saída de -{quantidade} un. em '{item.nome}'{detalhe}",
            )
            return item.to_dict()

    def buscar_produto(
        self, codigo: str, metodo: Literal["hash", "bst", "binaria"] = "hash"
    ) -> dict[str, Any]:
        if metodo not in COMPLEXIDADES_BUSCA:
            raise ValueError("Método de busca inválido. Use 'hash', 'bst' ou 'binaria'.")
        with self._lock:
            started = time.perf_counter()
            if metodo == "hash":
                encontrado = self._indice_hash.get(codigo)
            elif metodo == "bst":
                try:
                    encontrado = self._arvore_produtos.get(codigo)
                except KeyError:
                    encontrado = None
            else:
                idx = binary_search(self._vetor_ordenado, codigo, key=lambda p: p.codigo)
                encontrado = self._vetor_ordenado[idx] if idx >= 0 else None
            elapsed_us = round((time.perf_counter() - started) * 1_000_000, 3)

            if encontrado is None:
                raise ProductNotFoundError(
                    f"Produto '{codigo}' não encontrado via método '{metodo}'."
                )
            tempo_c, espaco_c = COMPLEXIDADES_BUSCA[metodo]
            return {
                "metodo": metodo,
                "complexidadeTempo": tempo_c,
                "complexidadeEspaco": espaco_c,
                "tempoUs": elapsed_us,
                "produto": encontrado.to_dict(),
            }

    def criar_pedido(
        self,
        codigo_produto: str,
        quantidade: int,
        prioridade: int = 3,
        cliente: str = "Visitante ORIGEM",
        aguardar: bool = True,
        timeout: float = 5.0,
    ) -> dict[str, Any]:
        if quantidade <= 0:
            raise ValueError("Quantidade do pedido deve ser maior que zero.")
        if prioridade not in (1, 2, 3):
            raise ValueError("Prioridade deve ser 1 (urgente), 2 (expressa) ou 3 (padrão).")

        done_event = Event()
        with self._lock:
            self._pedido_seq += 1
            pedido = PedidoComercial(
                id=f"ped-{self._pedido_seq:04d}",
                codigo_produto=codigo_produto.strip(),
                quantidade=int(quantidade),
                prioridade=int(prioridade),
                cliente=cliente.strip() or "Visitante ORIGEM",
                status="enfileirado",
                sequencia=self._pedido_seq,
                criado_em=_now_iso(),
            )
            # 1. Fila FIFO registra ordem exata de recebimento
            self._fila_recebimento.put(pedido.id)
            # 2. Lista priorizada ordena a saída de estoque por (prioridade, sequencia)
            ordered_insert(
                self._fila_saida_priorizada,
                pedido,
                key=lambda p: (p.prioridade, p.sequencia),
            )
            self._pedidos_hash.set(pedido.id, pedido)
            self._pedidos_lista.append(pedido)
            self._order_events[pedido.id] = done_event
            running = self._running

        if running:
            # Despacha sinal pelo canal produtor-consumidor sincronizado (SyncBuffer)
            self._buffer.put(pedido.id)
            if aguardar:
                done_event.wait(timeout=timeout)
        else:
            # Permite uso síncrono em testes unitários sem iniciar threads, se desejado
            self._processar_proximo_priorizado()

        with self._lock:
            return pedido.to_dict()

    def _worker_loop(self) -> None:
        while True:
            try:
                self._buffer.get()
            except BufferClosed:
                return
            self._processar_proximo_priorizado()

    def _processar_proximo_priorizado(self) -> PedidoComercial | None:
        with self._lock:
            if not self._fila_saida_priorizada:
                return None
            # Retira o pedido de maior prioridade (menor valor numérico; empate em FIFO)
            pedido = self._fila_saida_priorizada.pop(0)
            produto = self._indice_hash.get(pedido.codigo_produto)
            if produto is None:
                pedido.status = "rejeitado_estoque"
                pedido.motivo = f"Produto '{pedido.codigo_produto}' inexistente."
            elif produto.quantidade < pedido.quantidade:
                pedido.status = "rejeitado_estoque"
                pedido.motivo = (
                    f"Estoque insuficiente (disponível={produto.quantidade}, "
                    f"solicitado={pedido.quantidade})."
                )
            else:
                produto.quantidade -= pedido.quantidade
                pedido.status = "concluido"
                pedido.motivo = None
                self._registrar_operacao_locked(
                    tipo="pedido_concluido",
                    codigo_produto=produto.codigo,
                    quantidade=pedido.quantidade,
                    pedido_id=pedido.id,
                    descricao=(
                        f"Pedido {pedido.id} (prioridade {pedido.prioridade}) "
                        f"baixou {pedido.quantidade} un. de '{produto.nome}'"
                    ),
                )
            pedido.processado_em = _now_iso()
            event = self._order_events.get(pedido.id)
            if event is not None:
                event.set()
            return pedido

    def simular_pedidos_concorrentes(
        self,
        codigo_produto: str,
        total_requisicoes: int = 10,
        quantidade_por_pedido: int = 1,
        prioridades: list[int] | None = None,
    ) -> dict[str, Any]:
        """Dispara N threads produtoras simultâneas disputando o mesmo produto."""
        if total_requisicoes < 2 or total_requisicoes > 50:
            raise ValueError("total_requisicoes deve estar entre 2 e 50.")
        if quantidade_por_pedido < 1:
            raise ValueError("quantidade_por_pedido deve ser >= 1.")

        with self._lock:
            produto = self._indice_hash.get(codigo_produto)
            if produto is None:
                raise ProductNotFoundError(f"Produto '{codigo_produto}' não encontrado.")
            estoque_inicial = produto.quantidade

        if not self._running:
            self.start()

        barrier = Barrier(total_requisicoes)
        resultados: list[dict[str, Any]] = [None] * total_requisicoes  # type: ignore[list-item]

        def produtor(idx: int) -> None:
            prio = (
                prioridades[idx % len(prioridades)]
                if prioridades
                else ((idx % 3) + 1)
            )
            barrier.wait()
            resultados[idx] = self.criar_pedido(
                codigo_produto=codigo_produto,
                quantidade=quantidade_por_pedido,
                prioridade=prio,
                cliente=f"Thread-{idx + 1}",
                aguardar=True,
                timeout=10.0,
            )

        threads = [
            Thread(target=produtor, args=(i,), name=f"sim-producer-{i + 1}")
            for i in range(total_requisicoes)
        ]
        for t in threads:
            t.start()
        for t in threads:
            t.join(timeout=15.0)

        with self._lock:
            estoque_final = self._indice_hash.get(codigo_produto).quantidade

        concluidos = sum(1 for r in resultados if r and r["status"] == "concluido")
        rejeitados = sum(1 for r in resultados if r and r["status"] == "rejeitado_estoque")
        return {
            "codigoProduto": codigo_produto,
            "estoqueInicial": estoque_inicial,
            "estoqueFinal": estoque_final,
            "totalRequisicoes": total_requisicoes,
            "quantidadePorPedido": quantidade_por_pedido,
            "concluidos": concluidos,
            "rejeitados": rejeitados,
            "estoqueNegativoPrevenido": estoque_final >= 0,
            "oversellingPrevenido": concluidos * quantidade_por_pedido <= estoque_inicial,
            "pedidos": resultados,
        }

    def consultar_pedido(self, pedido_id: str) -> dict[str, Any]:
        with self._lock:
            pedido = self._pedidos_hash.get(pedido_id)
            if pedido is None:
                raise OrderNotFoundError(f"Pedido '{pedido_id}' não encontrado.")
            return pedido.to_dict()

    def listar_pedidos(self) -> dict[str, Any]:
        with self._lock:
            return {
                "pedidos": [p.to_dict() for p in self._pedidos_lista],
                "filaRecebimentoFifo": list(self._fila_recebimento),
                "filaPriorizadaPendente": [p.to_dict() for p in self._fila_saida_priorizada],
                "workersAtivos": sum(1 for w in self._workers if w.is_alive()),
            }

    def listar_historico(self) -> list[dict[str, Any]]:
        with self._lock:
            return [op.to_dict() for op in self._historico]

    def desfazer_ultima_operacao(self) -> dict[str, Any]:
        with self._lock:
            if not self._historico:
                raise EmptyHistoryError("Pilha de histórico vazia; nenhuma operação para desfazer.")
            op: OperacaoHistorico = self._historico.peek()

            if op.tipo == "entrada_estoque":
                prod = self._indice_hash.get(op.codigo_produto)
                if prod is None:
                    raise UndoConflictError(
                        f"Produto '{op.codigo_produto}' não existe mais para reverter entrada."
                    )
                if prod.quantidade < op.quantidade:
                    raise UndoConflictError(
                        f"Não é possível desfazer entrada de {op.quantidade} un. em '{op.codigo_produto}': "
                        f"saldo atual ({prod.quantidade}) ficaria negativo."
                    )
                self._historico.pop()
                prod.quantidade -= op.quantidade
                saldo = prod.quantidade
            elif op.tipo == "saida_estoque":
                prod = self._indice_hash.get(op.codigo_produto)
                if prod is None:
                    raise UndoConflictError(
                        f"Produto '{op.codigo_produto}' não existe mais para reverter saída."
                    )
                self._historico.pop()
                prod.quantidade += op.quantidade
                saldo = prod.quantidade
            elif op.tipo == "pedido_concluido":
                prod = self._indice_hash.get(op.codigo_produto)
                if prod is None:
                    raise UndoConflictError(
                        f"Produto '{op.codigo_produto}' não existe mais para estornar pedido."
                    )
                self._historico.pop()
                prod.quantidade += op.quantidade
                if op.pedido_id:
                    pedido = self._pedidos_hash.get(op.pedido_id)
                    if pedido is not None:
                        pedido.status = "cancelado"
                        pedido.motivo = "Estornado via desfazer (pilha de histórico)."
                saldo = prod.quantidade
            elif op.tipo == "cadastro_produto":
                prod = self._indice_hash.get(op.codigo_produto)
                if prod is None:
                    raise UndoConflictError(
                        f"Produto '{op.codigo_produto}' já foi removido."
                    )
                self._historico.pop()
                self._remover_indices_locked(prod)
                saldo = None
            elif op.tipo == "remocao_produto":
                snap = op.snapshot_anterior
                if not snap:
                    raise UndoConflictError("Snapshot ausente para restaurar produto removido.")
                if self._indice_hash.get(op.codigo_produto) is not None:
                    raise UndoConflictError(
                        f"Produto '{op.codigo_produto}' já existe no estoque."
                    )
                self._historico.pop()
                restaurado = ProdutoEstoque(**snap)
                self._inserir_indices_locked(restaurado)
                saldo = restaurado.quantidade
            else:
                raise UndoConflictError(f"Tipo de operação desconhecido: {op.tipo}")

            return {
                "operacaoDesfeita": op.to_dict(),
                "saldoAtual": saldo,
                "operacoesRestantes": len(self._historico),
            }

    def verificar_consistencia_indices(self) -> dict[str, Any]:
        """Verifica se LinkedList, HashTable, SearchTree e vetor ordenado estão sincronizados."""
        with self._lock:
            codigos_lista = sorted(p.codigo for p in self._estoque_lista)
            codigos_hash = sorted(k for k, _ in self._indice_hash.items())
            codigos_bst = [k for k, _ in self._arvore_produtos.items()]
            codigos_vetor = [p.codigo for p in self._vetor_ordenado]
            sincronizados = (
                codigos_lista == codigos_hash == codigos_bst == codigos_vetor
                and len(self._estoque_lista)
                == self._indice_hash.size
                == len(self._vetor_ordenado)
            )
            return {
                "sincronizados": sincronizados,
                "totalLista": len(self._estoque_lista),
                "totalHash": self._indice_hash.size,
                "totalBst": len(codigos_bst),
                "totalVetorOrdenado": len(codigos_vetor),
            }

    def resumo_estado(self) -> dict[str, Any]:
        with self._lock:
            return {
                "persistencia": PERSISTENCIA_MODELO,
                "totalProdutos": len(self._estoque_lista),
                "totalUnidades": sum(p.quantidade for p in self._estoque_lista),
                "totalPedidos": len(self._pedidos_lista),
                "pendentesPriorizados": len(self._fila_saida_priorizada),
                "tamanhoHistoricoPilha": len(self._historico),
                "workersAtivos": sum(1 for w in self._workers if w.is_alive()),
                "estruturas": {
                    "estoque": "LinkedList (origem_aed.structures)",
                    "indiceProduto": "HashTable (origem_aed.structures)",
                    "localizacaoArvore": "SearchTree BST (origem_aed.structures)",
                    "buscaOrdenada": "binary_search sobre vetor ordenado (origem_aed.algorithms)",
                    "recebimentoPedidos": "Queue FIFO (origem_aed.structures)",
                    "priorizacaoSaida": "ordered_insert por (prioridade, sequencia) (origem_aed.algorithms)",
                    "historicoDesfazer": "Stack LIFO (origem_aed.structures)",
                    "canalConcorrente": "SyncBuffer + CircularQueue + Condition + threading.Thread (origem_aed.concurrency)",
                },
            }


inventory_manager = InventoryOrderManager(worker_count=2, buffer_capacity=64)
