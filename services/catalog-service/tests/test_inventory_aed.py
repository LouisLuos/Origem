"""Testes automatizados da Frente A: AED e concorrência no domínio comercial."""
from __future__ import annotations

from pathlib import Path
import sys
from threading import Barrier, Thread

SERVICE_ROOT = Path(__file__).resolve().parent.parent
SERVICES_DIR = SERVICE_ROOT.parent
for path in (SERVICE_ROOT, SERVICES_DIR):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))

from app.inventory import (  # noqa: E402
    DuplicateProductError,
    EmptyHistoryError,
    InsufficientStockError,
    InventoryOrderManager,
    OrderNotFoundError,
    ProductNotFoundError,
    UndoConflictError,
)
from origem_aed import HashTable, LinkedList, Queue, Stack, ordered_insert  # noqa: E402


def _seed_manager(worker_count: int = 2) -> InventoryOrderManager:
    mgr = InventoryOrderManager(worker_count=worker_count, buffer_capacity=64)
    mgr.carregar_catalogo(
        [
            {
                "id": "p03",
                "nome": "Vaso de barro pintado",
                "artesao": "Dona Lourdes",
                "polo": "Alto do Moura",
                "tecnica": "Cerâmica Figurativa",
                "preco": 95.0,
                "estoque": 0,
            },
            {
                "id": "p01",
                "nome": "Boneco de barro Vitalino",
                "artesao": "Mestre Severino",
                "polo": "Alto do Moura",
                "tecnica": "Cerâmica Figurativa",
                "preco": 180.0,
                "estoque": 5,
            },
            {
                "id": "p02",
                "nome": "Cena de forró em barro",
                "artesao": "Mestre Severino",
                "polo": "Alto do Moura",
                "tecnica": "Cerâmica Figurativa",
                "preco": 260.0,
                "estoque": 2,
            },
        ]
    )
    return mgr


def test_estruturas_vazias_e_operacoes_basicas():
    lista = LinkedList()
    fila = Queue()
    pilha = Stack()
    assert len(lista) == 0 and len(fila) == 0 and len(pilha) == 0

    for fn in (lista.pop_front, fila.get, pilha.pop, pilha.peek):
        try:
            fn()
            raise AssertionError("Esperava IndexError em estrutura vazia")
        except IndexError:
            pass

    mgr = InventoryOrderManager()
    assert mgr.listar_estoque() == []
    try:
        mgr.desfazer_ultima_operacao()
        raise AssertionError("Esperava EmptyHistoryError")
    except EmptyHistoryError:
        pass
    try:
        mgr.buscar_produto("p99", metodo="hash")
        raise AssertionError("Esperava ProductNotFoundError")
    except ProductNotFoundError:
        pass


def test_insercao_remocao_consulta_e_consistencia_indices():
    mgr = _seed_manager()
    assert mgr.verificar_consistencia_indices()["sincronizados"] is True

    # Cadastro sincroniza todas as 4 estruturas
    novo = mgr.cadastrar_produto(
        codigo="p10",
        nome="Máscara de Papangu",
        artesao="Lula Vassoureiro",
        polo="Bezerros",
        tecnica="Papel Machê",
        preco=90.0,
        quantidade=4,
    )
    assert novo["codigo"] == "p10"
    assert mgr.verificar_consistencia_indices()["sincronizados"] is True

    # Duplicado rejeitado
    try:
        mgr.cadastrar_produto("p10", "Duplicado", "A", "B", "C", 10.0, 1)
        raise AssertionError("Esperava DuplicateProductError")
    except DuplicateProductError:
        pass

    # Busca por Hash, BST e Busca Binária retornam o mesmo produto
    for metodo in ("hash", "bst", "binaria"):
        res = mgr.buscar_produto("p10", metodo=metodo)
        assert res["produto"]["codigo"] == "p10"
        assert res["produto"]["quantidade"] == 4
        assert res["tempoUs"] >= 0

    # Percurso em ordem da BST retorna códigos ordenados
    codigos_bst = [p["codigo"] for p in mgr.listar_estoque_ordenado_bst()]
    assert codigos_bst == ["p01", "p02", "p03", "p10"]

    # Remoção mantém todos os índices sincronizados
    removido = mgr.remover_produto("p10")
    assert removido["codigo"] == "p10"
    assert mgr.verificar_consistencia_indices()["sincronizados"] is True
    for metodo in ("hash", "bst", "binaria"):
        try:
            mgr.buscar_produto("p10", metodo=metodo)
            raise AssertionError(f"Produto deveria ter sido removido de {metodo}")
        except ProductNotFoundError:
            pass


def test_entradas_saidas_estoque_insuficiente_e_pilha_desfazer():
    mgr = _seed_manager()
    mgr.registrar_entrada("p01", 3, "Reposição de lote")
    assert mgr.buscar_produto("p01", "hash")["produto"]["quantidade"] == 8

    mgr.registrar_saida("p01", 2, "Retirada em feira")
    assert mgr.buscar_produto("p01", "bst")["produto"]["quantidade"] == 6

    # Estoque insuficiente nunca gera saldo negativo
    try:
        mgr.registrar_saida("p01", 99)
        raise AssertionError("Esperava InsufficientStockError")
    except InsufficientStockError:
        pass
    assert mgr.buscar_produto("p01", "binaria")["produto"]["quantidade"] == 6

    # Desfazer saída (topo da pilha) restaura 8
    d1 = mgr.desfazer_ultima_operacao()
    assert d1["operacaoDesfeita"]["tipo"] == "saida_estoque"
    assert d1["saldoAtual"] == 8

    # Desfazer entrada restaura 5
    d2 = mgr.desfazer_ultima_operacao()
    assert d2["operacaoDesfeita"]["tipo"] == "entrada_estoque"
    assert d2["saldoAtual"] == 5

    # Conflito de desfazer quando saldo já foi consumido (evita saldo negativo)
    mgr.registrar_entrada("p03", 2)  # p03: 0 -> 2
    mgr.registrar_saida("p03", 2)    # p03: 2 -> 0
    mgr.desfazer_ultima_operacao()   # desfaz saída -> 2
    mgr.criar_pedido("p03", 2, prioridade=1, cliente="Ana", aguardar=True)  # consome 2 -> 0
    # Estorna pedido concluído -> 2
    d_ped = mgr.desfazer_ultima_operacao()
    assert d_ped["operacaoDesfeita"]["tipo"] == "pedido_concluido"
    assert d_ped["saldoAtual"] == 2
    assert mgr.consultar_pedido(d_ped["operacaoDesfeita"]["pedido_id"])["status"] == "cancelado"

    # Desfazer cadastro e remoção mantém consistência
    mgr.cadastrar_produto("p77", "Peça X", "Art", "Recife", "Barro", 50.0, 3)
    mgr.desfazer_ultima_operacao()
    assert mgr.verificar_consistencia_indices()["sincronizados"] is True
    mgr.remover_produto("p02")
    mgr.desfazer_ultima_operacao()
    assert mgr.buscar_produto("p02", "hash")["produto"]["quantidade"] == 2
    assert mgr.verificar_consistencia_indices()["sincronizados"] is True


def test_conflito_desfazer_entrada_ja_consumida():
    mgr = _seed_manager()
    mgr.registrar_entrada("p03", 3)  # saldo 3
    # Consome 2 sem empilhar nova entrada por cima manipulando pedido e simulando cenário real:
    # Aqui testamos diretamente o caso de entrada no topo com saldo insuficiente
    mgr._indice_hash.get("p03").quantidade = 1  # saldo menor que a entrada de 3
    try:
        mgr.desfazer_ultima_operacao()
        raise AssertionError("Esperava UndoConflictError")
    except UndoConflictError:
        pass
    # Pilha preservada sem corrupção
    assert len(mgr.listar_historico()) == 1


def test_fila_fifo_vs_insercao_ordenada_prioridades_e_empates():
    # Testa estabilidade da inserção ordenada com prioridades iguais
    itens: list[tuple[int, int, str]] = []
    ordered_insert(itens, (3, 1, "ped-1"), key=lambda x: (x[0], x[1]))
    ordered_insert(itens, (1, 2, "ped-2"), key=lambda x: (x[0], x[1]))
    ordered_insert(itens, (2, 3, "ped-3"), key=lambda x: (x[0], x[1]))
    ordered_insert(itens, (1, 4, "ped-4"), key=lambda x: (x[0], x[1]))
    ordered_insert(itens, (2, 5, "ped-5"), key=lambda x: (x[0], x[1]))
    assert [x[2] for x in itens] == ["ped-2", "ped-4", "ped-3", "ped-5", "ped-1"]

    # Valida no manager (sem workers automáticos para inspecionar as duas filas antes do consumo)
    mgr = _seed_manager()
    # Enfileira diretamente na estrutura interna sem disparar processamento imediato
    # usando o mesmo caminho de criar_pedido com _running=False? Não: com _running=False ele processa.
    # Então testamos a ordem de execução quando há estoque limitado (saldo p02 = 2):
    # Se colocarmos 3 pedidos na fila priorizada antes de processar:
    mgr.start()
    mgr.close()
    # Inserção manual sob lock para provar que FIFO != Priorizada
    with mgr._lock:
        for seq, (prio, cli) in enumerate([(3, "Baixa-1"), (1, "Urgente-1"), (1, "Urgente-2")], start=1):
            from app.inventory import PedidoComercial, _now_iso

            ped = PedidoComercial(
                id=f"ped-{seq:04d}",
                codigo_produto="p02",
                quantidade=1,
                prioridade=prio,
                cliente=cli,
                status="enfileirado",
                sequencia=seq,
                criado_em=_now_iso(),
            )
            mgr._fila_recebimento.put(ped.id)
            ordered_insert(mgr._fila_saida_priorizada, ped, key=lambda p: (p.prioridade, p.sequencia))
            mgr._pedidos_hash.set(ped.id, ped)
            mgr._pedidos_lista.append(ped)

    estado = mgr.listar_pedidos()
    # Fila FIFO preserva chegada exata: ped-0001 (prio 3), ped-0002 (prio 1), ped-0003 (prio 1)
    assert estado["filaRecebimentoFifo"] == ["ped-0001", "ped-0002", "ped-0003"]
    # Fila priorizada coloca urgentes primeiro mantendo FIFO no empate: ped-0002, ped-0003, ped-0001
    assert [p["id"] for p in estado["filaPriorizadaPendente"]] == ["ped-0002", "ped-0003", "ped-0001"]

    # Ao processar os 3 pedidos com saldo=2, os 2 urgentes vencem e o de baixa prioridade é rejeitado!
    p_first = mgr._processar_proximo_priorizado()
    p_second = mgr._processar_proximo_priorizado()
    p_third = mgr._processar_proximo_priorizado()
    assert p_first and p_first.id == "ped-0002" and p_first.status == "concluido"
    assert p_second and p_second.id == "ped-0003" and p_second.status == "concluido"
    assert p_third and p_third.id == "ped-0001" and p_third.status == "rejeitado_estoque"
    assert mgr.buscar_produto("p02", "hash")["produto"]["quantidade"] == 0


def test_colisoes_tabela_hash_codigos_produto():
    class CollidingCode(str):
        def __hash__(self) -> int:
            return 42

    ht = HashTable(capacity=4)
    for i in range(25):
        ht.set(CollidingCode(f"p{i:03d}"), i)
    assert ht.size == 25
    for i in range(25):
        assert ht.get(CollidingCode(f"p{i:03d}")) == i
    assert ht.remove(CollidingCode("p012")) is True
    assert ht.get(CollidingCode("p012")) is None
    assert ht.size == 24


def test_concorrencia_real_pedidos_disputando_mesmo_estoque():
    mgr = _seed_manager(worker_count=4)
    mgr.start()
    try:
        sim = mgr.simular_pedidos_concorrentes(
            codigo_produto="p01",  # saldo inicial = 5
            total_requisicoes=20,
            quantidade_por_pedido=1,
        )
        assert sim["estoqueInicial"] == 5
        assert sim["estoqueFinal"] == 0
        assert sim["concluidos"] == 5
        assert sim["rejeitados"] == 15
        assert sim["estoqueNegativoPrevenido"] is True
        assert sim["oversellingPrevenido"] is True
        assert mgr.verificar_consistencia_indices()["sincronizados"] is True

        # Desfazer concorrente seguro: 5 threads tentam desfazer 5 pedidos concluídos
        barrier = Barrier(5)
        undone = []

        def undo_worker():
            barrier.wait()
            undone.append(mgr.desfazer_ultima_operacao())

        threads = [Thread(target=undo_worker) for _ in range(5)]
        for t in threads:
            t.start()
        for t in threads:
            t.join(timeout=5)
        assert len(undone) == 5
        assert mgr.buscar_produto("p01", "hash")["produto"]["quantidade"] == 5
    finally:
        mgr.close()
    assert mgr.listar_pedidos()["workersAtivos"] == 0


def test_pedido_inexistente():
    mgr = _seed_manager()
    try:
        mgr.consultar_pedido("ped-9999")
        raise AssertionError("Esperava OrderNotFoundError")
    except OrderNotFoundError:
        pass


def test_endpoints_comerciais_fastapi():
    try:
        from fastapi.testclient import TestClient
        from app.main import app
    except ModuleNotFoundError:
        return  # Permite rodar a suíte pura em ambientes sem FastAPI instalado

    with TestClient(app) as client:
        est = client.get("/api/v1/estoque")
        assert est.status_code == 200
        body = est.json()
        assert body["totalProdutos"] >= 14
        assert body["workersAtivos"] >= 1
        assert "Em memória" in body["persistencia"]

        # Busca por hash, bst e binária
        for metodo in ("hash", "bst", "binaria"):
            r = client.get(f"/api/v1/estoque/busca/p01?metodo={metodo}")
            assert r.status_code == 200
            assert r.json()["metodo"] == metodo
            assert r.json()["produto"]["codigo"] == "p01"

        assert client.get("/api/v1/estoque/busca/nao-existe?metodo=bst").status_code == 404

        # Entrada e saída
        ent = client.post("/api/v1/estoque/p01/entrada", json={"quantidade": 2, "motivo": "Teste"})
        assert ent.status_code == 200
        saldo_apos_entrada = ent.json()["quantidade"]

        sai = client.post("/api/v1/estoque/p01/saida", json={"quantidade": 1})
        assert sai.status_code == 200
        assert sai.json()["quantidade"] == saldo_apos_entrada - 1

        # Saída excessiva -> 409
        assert client.post("/api/v1/estoque/p01/saida", json={"quantidade": 9999}).status_code == 409

        # Criar pedido e consultar
        ped = client.post(
            "/api/v1/pedidos",
            json={"codigoProduto": "p01", "quantidade": 1, "prioridade": 1, "cliente": "Teste API"},
        )
        assert ped.status_code == 201
        ped_id = ped.json()["id"]
        assert ped.json()["status"] == "concluido"
        assert client.get(f"/api/v1/pedidos/{ped_id}").status_code == 200

        # Simulação concorrente
        sim = client.post(
            "/api/v1/pedidos/simulacao-concorrente",
            json={"codigoProduto": "p02", "totalRequisicoes": 6, "quantidadePorPedido": 1},
        )
        assert sim.status_code == 200
        assert sim.json()["estoqueNegativoPrevenido"] is True
        assert sim.json()["oversellingPrevenido"] is True

        # Histórico e desfazer
        hist = client.get("/api/v1/estoque/historico")
        assert hist.status_code == 200 and hist.json()["total"] >= 3
        undo = client.post("/api/v1/estoque/desfazer")
        assert undo.status_code == 200

        # Cadastro e remoção
        cad = client.post(
            "/api/v1/estoque/produtos",
            json={
                "codigo": "p-novo-test",
                "nome": "Peça Teste",
                "artesao": "Mestre",
                "polo": "Caruaru",
                "tecnica": "Cerâmica",
                "preco": 120.0,
                "quantidade": 3,
            },
        )
        assert cad.status_code == 201
        assert client.delete("/api/v1/estoque/produtos/p-novo-test").status_code == 200


if __name__ == "__main__":
    test_fns = [
        test_estruturas_vazias_e_operacoes_basicas,
        test_insercao_remocao_consulta_e_consistencia_indices,
        test_entradas_saidas_estoque_insuficiente_e_pilha_desfazer,
        test_conflito_desfazer_entrada_ja_consumida,
        test_fila_fifo_vs_insercao_ordenada_prioridades_e_empates,
        test_colisoes_tabela_hash_codigos_produto,
        test_concorrencia_real_pedidos_disputando_mesmo_estoque,
        test_pedido_inexistente,
        test_endpoints_comerciais_fastapi,
    ]
    for fn in test_fns:
        fn()
        print(f"PASS: {fn.__name__}")
    print(f"ALL {len(test_fns)} TESTS PASSED")

