"""Compatibilidade com imports locais de monitoring.concurrency via pacote compartilhado origem_aed."""
from pathlib import Path
import sys

try:
    from origem_aed.concurrency import BufferClosed, SyncBuffer, race_demo
except ModuleNotFoundError:
    _services_dir = str(Path(__file__).resolve().parents[2])
    if _services_dir not in sys.path:
        sys.path.insert(0, _services_dir)
    from origem_aed.concurrency import BufferClosed, SyncBuffer, race_demo

__all__ = ["BufferClosed", "SyncBuffer", "race_demo"]

if __name__ == "__main__":
    print(race_demo())
