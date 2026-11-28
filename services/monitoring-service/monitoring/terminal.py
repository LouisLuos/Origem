"""Monitor de terminal. Executar via monitor.sh após instalar as dependências."""
import json
import os
import time
from contextlib import suppress
from datetime import datetime, timezone

import psutil

from .algorithms import quick_sort
from .sources import read_host


def main():
    # Prepara os contadores por processo para o primeiro intervalo de CPU.
    for process in psutil.process_iter():
        with suppress(psutil.Error):
            process.cpu_percent()
    with open(os.getenv("MONITOR_LOG", "monitor.log"), "a", encoding="utf-8") as log:
        try:
            while True:
                sample = read_host().model_dump()
                processes = [p.info for p in psutil.process_iter(["pid", "name", "cpu_percent"])]
                quick_sort(processes, key=lambda p: (-(p["cpu_percent"] or 0), p["pid"]))
                sample["top_processes_by_cpu"] = processes[:5]
                sample["timestamp"] = datetime.now(timezone.utc).isoformat()
                line = json.dumps(sample, ensure_ascii=False)
                print(line, flush=True)
                print(line, file=log, flush=True)
                time.sleep(5)
        except KeyboardInterrupt:
            return


if __name__ == "__main__":
    main()
