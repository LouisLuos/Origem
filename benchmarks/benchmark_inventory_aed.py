"""Benchmark sintético das estruturas de AED e concorrência (N = 100, 1.000, 5.000).

Execução sem dependências externas (apenas biblioteca padrão do Python):
    python benchmarks/benchmark_inventory_aed.py
"""
from __future__ import annotations

from datetime import datetime, timezone
import json
from pathlib import Path
import platform
import random
import statistics
import sys
import time

REPO_ROOT = Path(__file__).resolve().parent.parent
SERVICES_DIR = REPO_ROOT / "services"
CATALOG_DIR = SERVICES_DIR / "catalog-service"
for p in (SERVICES_DIR, CATALOG_DIR):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from app.inventory import InventoryOrderManager  # noqa: E402
from origem_aed import ordered_insert  # noqa: E402

VOLUMES = (100, 1000, 5000)
LOOKUPS_PER_RUN = 500
REPEATS = 3
SEED = 42


def gerar_produtos_sinteticos(n: int, seed: int = SEED) -> list[dict]:
    rng = random.Random(seed)
    codigos = [f"p{i:05d}" for i in range(1, n + 1)]
    # Embaralha os códigos para evitar degradação trivial da BST na carga sequencial.
    rng.shuffle(codigos)
    polos = ("Alto do Moura", "Bezerros", "Pesqueira", "Tracunhaém", "Passira")
    tecnicas = ("Cerâmica Figurativa", "Xilogravura", "Renda Renascença", "Couro", "Bordado")
    return [
        {
            "codigo": code,
            "nome": f"Peça sintética {code}",
            "artesao": f"Artesão {(idx % 25) + 1}",
            "polo": polos[idx % len(polos)],
            "tecnica": tecnicas[idx % len(tecnicas)],
            "preco": round(50.0 + (idx % 300), 2),
            "quantidade": 10 + (idx % 20),
        }
        for idx, code in enumerate(codigos)
    ]


def medir_volume(n: int) -> dict:
    produtos = gerar_produtos_sinteticos(n)
    rng = random.Random(SEED + n)
    amostra_codigos = [produtos[rng.randrange(n)]["codigo"] for _ in range(LOOKUPS_PER_RUN)]

    tempos_carga_ms: list[float] = []
    tempos_hash_ms: list[float] = []
    tempos_bst_ms: list[float] = []
    tempos_bin_ms: list[float] = []
    tempos_prioridade_ms: list[float] = []
    tempos_concorrente_ms: list[float] = []

    for _ in range(REPEATS):
        mgr = InventoryOrderManager(worker_count=4, buffer_capacity=128)
        t0 = time.perf_counter()
        mgr.carregar_catalogo(produtos)
        tempos_carga_ms.append((time.perf_counter() - t0) * 1000)
        assert mgr.verificar_consistencia_indices()["sincronizados"] is True

        for metodo, bucket in (
            ("hash", tempos_hash_ms),
            ("bst", tempos_bst_ms),
            ("binaria", tempos_bin_ms),
        ):
            ts = time.perf_counter()
            for code in amostra_codigos:
                res = mgr.buscar_produto(code, metodo=metodo)
                assert res["produto"]["codigo"] == code
            bucket.append((time.perf_counter() - ts) * 1000)

        # Inserção ordenada de N pedidos por (prioridade, sequencia)
        fila_prio: list[tuple[int, int]] = []
        tp = time.perf_counter()
        for seq in range(1, n + 1):
            prio = (seq * 7) % 3 + 1
            ordered_insert(fila_prio, (prio, seq), key=lambda x: x)
        tempos_prioridade_ms.append((time.perf_counter() - tp) * 1000)
        assert fila_prio == sorted(fila_prio)

        # Processamento concorrente real (20 threads disputando 1 produto)
        mgr.start()
        try:
            tc = time.perf_counter()
            sim = mgr.simular_pedidos_concorrentes(
                codigo_produto=produtos[0]["codigo"],
                total_requisicoes=20,
                quantidade_por_pedido=1,
            )
            tempos_concorrente_ms.append((time.perf_counter() - tc) * 1000)
            assert sim["estoqueNegativoPrevenido"] is True
            assert sim["oversellingPrevenido"] is True
        finally:
            mgr.close()

    return {
        "volume": n,
        "lookups": LOOKUPS_PER_RUN,
        "repeats": REPEATS,
        "carga_indexacao_mediana_ms": round(statistics.median(tempos_carga_ms), 3),
        "busca_hash_500_mediana_ms": round(statistics.median(tempos_hash_ms), 3),
        "busca_bst_500_mediana_ms": round(statistics.median(tempos_bst_ms), 3),
        "busca_binaria_500_mediana_ms": round(statistics.median(tempos_bin_ms), 3),
        "insercao_ordenada_n_pedidos_mediana_ms": round(statistics.median(tempos_prioridade_ms), 3),
        "disputa_concorrente_20_threads_mediana_ms": round(statistics.median(tempos_concorrente_ms), 3),
    }


def main() -> None:
    resultados = [medir_volume(n) for n in VOLUMES]
    payload = {
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        "python": platform.python_version(),
        "platform": platform.platform(),
        "seed": SEED,
        "repeats": REPEATS,
        "lookups_por_metodo": LOOKUPS_PER_RUN,
        "resultados": resultados,
    }
    out_path = REPO_ROOT / "benchmarks" / "results" / "inventory_aed_benchmark.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")

    print("| Volume (N) | Carga + 4 Índices (ms) | Hash 500x (ms) | BST 500x (ms) | Binária 500x (ms) | Inserção Ordenada N pedidos (ms) | 20 Threads Concorrentes (ms) |")
    print("|---:|---:|---:|---:|---:|---:|---:|")
    for row in resultados:
        print(
            f"| {row['volume']} | {row['carga_indexacao_mediana_ms']:.3f} | "
            f"{row['busca_hash_500_mediana_ms']:.3f} | {row['busca_bst_500_mediana_ms']:.3f} | "
            f"{row['busca_binaria_500_mediana_ms']:.3f} | "
            f"{row['insercao_ordenada_n_pedidos_mediana_ms']:.3f} | "
            f"{row['disputa_concorrente_20_threads_mediana_ms']:.3f} |"
        )
    print(f"\nSalvo em: {out_path}")


if __name__ == "__main__":
    main()

