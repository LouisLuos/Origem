"""Aceite ponta a ponta do Compose, executado pela CI e diretamente no host."""
import json
import time
from urllib.error import URLError
from urllib.request import urlopen


def fetch(path):
    with urlopen(path, timeout=5) as response:
        return json.load(response)


def main():
    base = "http://127.0.0.1:3003/api/v1/monitoring"
    deadline = time.monotonic() + 100
    while time.monotonic() < deadline:
        try:
            sample = fetch(base + "/snapshot")
            containers = sample["containers"] or []
            services = sample["services"] or []
            if (sample["host"] and sample["host"]["cpu_percent_per_core"]
                    and sample["host"]["disk_total_bytes"] > 0
                    and len(containers) >= 4 and all(c["status"] == "running" for c in containers)
                    and any(c["cpu_percent"] is not None and c["memory_usage_bytes"] is not None
                            and c["memory_limit_bytes"] for c in containers)
                    and len(services) == 2 and all(s["healthy"] and s["uptime_seconds"] is not None
                                                   for s in services)):
                break
        except URLError:
            pass
        time.sleep(2)
    else:
        raise RuntimeError("Compose não publicou uma amostra completa com dados de CPU, RAM e saúde")
    events = fetch(base + "/events")
    assert any(e["kind"] == "health" and e["state"] == "up" for e in events)
    assert fetch("http://127.0.0.1:5173/api/v1/health")["service"] == "catalog-service"
    with urlopen("http://127.0.0.1:5173", timeout=5) as page:
        assert page.status == 200
    print("Host, quatro containers, duas APIs, frontend e eventos confirmados.")


if __name__ == "__main__":
    main()
