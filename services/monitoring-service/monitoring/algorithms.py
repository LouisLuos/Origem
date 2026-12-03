"""Compatibilidade com imports locais de monitoring.algorithms via pacote compartilhado origem_aed."""
from pathlib import Path
import sys

try:
    from origem_aed.algorithms import (
        binary_search,
        identity,
        insertion_sort,
        merge_sort,
        ordered_insert,
        quick_sort,
        selection_sort,
        sequential_search,
    )
except ModuleNotFoundError:
    _services_dir = str(Path(__file__).resolve().parents[2])
    if _services_dir not in sys.path:
        sys.path.insert(0, _services_dir)
    from origem_aed.algorithms import (
        binary_search,
        identity,
        insertion_sort,
        merge_sort,
        ordered_insert,
        quick_sort,
        selection_sort,
        sequential_search,
    )

__all__ = [
    "binary_search",
    "identity",
    "insertion_sort",
    "merge_sort",
    "ordered_insert",
    "quick_sort",
    "selection_sort",
    "sequential_search",
]
