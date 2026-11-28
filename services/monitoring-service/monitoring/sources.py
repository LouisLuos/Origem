import json
import os
import time

import httpx
import psutil

from .algorithms import insertion_sort, merge_sort, selection_sort
from .models import Container, Host, Process, Service
from .structures import HashTable, SearchTree


def read_host():
    cpu = psutil.cpu_percent(percpu=True, interval=0.15)
    memory = psutil.virtual_memory()
    path = os.getenv("DISK_PROBE_PATH", os.path.abspath(os.sep))
    disk = psutil.disk_usage(path)
    io = psutil.disk_io_counters(nowrap=False)
    rows = []
    unreadable = threads = 0
    for process in psutil.process_iter(["name", "num_threads"], ad_value=None):
        count = process.info["num_threads"]
        if count is None:
            unreadable += 1
        else:
            threads += count
        rows.append(Process(pid=process.pid, name=process.info["name"], threads=count))
    merge_sort(rows, key=lambda item: (-(item.threads or 0), item.pid))
    return Host(cpu_percent_per_core=cpu, memory_total_bytes=memory.total,
                memory_used_bytes=memory.total - memory.available, memory_percent=memory.percent,
                disk_total_bytes=disk.total, disk_used_bytes=disk.used, disk_percent=disk.percent,
                disk_path=path, disk_read_bytes=io.read_bytes if io else None,
                disk_write_bytes=io.write_bytes if io else None, processes=len(rows),
                visible_threads=threads, processes_without_thread_count=unreadable,
                top_processes_by_threads=rows[:5])


def cpu_percentage(current, previous):
    if not previous:
        return None
    cpu = current.get("cpu_usage", {}).get("total_usage")
    old_cpu = previous.get("cpu_usage", {}).get("total_usage")
    system = current.get("system_cpu_usage")
    old_system = previous.get("system_cpu_usage")
    cores = current.get("online_cpus") or len(current.get("cpu_usage", {}).get("percpu_usage", []))
    if None in (cpu, old_cpu, system, old_system) or not cores or system <= old_system or cpu < old_cpu:
        return None
    return round(100 * cores * (cpu - old_cpu) / (system - old_system), 2)


class DockerSource:
    """Somente GETs ao Engine local. Nenhum conteúdo de Config.Env é publicado."""
    def __init__(self, client, project):
        self.client = client
        self.project = project
        self.previous = HashTable()

    def get(self, path, **params):
        response = self.client.get(path, params=params)
        response.raise_for_status()
        return response.json()

    def __call__(self):
        version = self.get("/version")["ApiVersion"]
        prefix = f"/v{version}/containers"
        filters = json.dumps({"label": [f"com.docker.compose.project={self.project}"]})
        found = self.get(f"{prefix}/json", all=1, filters=filters)
        rows, next_cpu = [], HashTable()
        for item in found:
            ident = item["Id"]
            try:
                info = self.get(f"{prefix}/{ident}/json")
            except httpx.HTTPStatusError as exc:
                if exc.response.status_code == 404:  # removido entre listagem e inspect
                    continue
                raise
            state, config = info["State"], info["HostConfig"]
            stats = {}
            if state["Running"]:
                try:
                    stats = self.get(f"{prefix}/{ident}/stats", stream="false", **{"one-shot": "true"})
                except httpx.HTTPError:
                    pass  # Preserva inspect e sinaliza stats indisponíveis.
            current = stats.get("cpu_stats", {})
            next_cpu.set(ident, current)
            nano = config.get("NanoCpus", 0)
            quota = config.get("CpuQuota", 0)
            period = config.get("CpuPeriod") or 100000
            limit = nano / 1e9 if nano else quota / period if quota > 0 else None
            rows.append(Container(id=ident, name=info["Name"].lstrip("/"), status=state["Status"],
                                  cpu_percent=cpu_percentage(current, self.previous.get(ident)),
                                  cpu_limit_cores=limit, cpuset=config.get("CpusetCpus") or None,
                                  memory_usage_bytes=stats.get("memory_stats", {}).get("usage"),
                                  memory_limit_bytes=config.get("Memory") or None,
                                  restarts=info["RestartCount"], oom_killed=state["OOMKilled"],
                                  stats_available=bool(current)))
        self.previous = next_cpu
        insertion_sort(rows, key=lambda row: row.name)
        return rows


class ServiceSource:
    def __init__(self, client, targets):
        self.client = client
        self.targets = SearchTree()
        for name, url in targets:
            self.targets.set(name, url)

    def __call__(self):
        rows = []
        for name, url in self.targets.items():
            start = time.perf_counter()
            status = uptime = None
            healthy = False
            try:
                response = self.client.get(url)
                status = response.status_code
                if response.is_success:
                    body = response.json()
                    healthy = isinstance(body, dict) and body.get("status") == "ok"
                    if healthy:
                        uptime = body.get("uptimeSeconds")
            except (httpx.RequestError, ValueError):
                pass
            rows.append(Service(name=name, healthy=healthy, http_status=status,
                                latency_ms=round((time.perf_counter() - start) * 1000, 2),
                                uptime_seconds=uptime))
        # Lista curta: falhas primeiro; dentro de cada grupo, a maior latência.
        selection_sort(rows, key=lambda row: (row.healthy, -row.latency_ms, row.name))
        return rows
