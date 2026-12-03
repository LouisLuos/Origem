"""Compatibilidade com imports locais de monitoring.structures via pacote compartilhado origem_aed."""
from pathlib import Path
import sys

try:
    from origem_aed.structures import (
        CircularQueue,
        HashTable,
        LinkedList,
        Node,
        Queue,
        SearchTree,
        Stack,
        TreeNode,
    )
except ModuleNotFoundError:
    _services_dir = str(Path(__file__).resolve().parents[2])
    if _services_dir not in sys.path:
        sys.path.insert(0, _services_dir)
    from origem_aed.structures import (
        CircularQueue,
        HashTable,
        LinkedList,
        Node,
        Queue,
        SearchTree,
        Stack,
        TreeNode,
    )

__all__ = [
    "CircularQueue",
    "HashTable",
    "LinkedList",
    "Node",
    "Queue",
    "SearchTree",
    "Stack",
    "TreeNode",
]
