import time

import httpx
from fastapi.testclient import TestClient

from monitoring.api import app
from monitoring.collector import Collector, Store
from monitoring.models import Container
from monitoring.sources import DockerSource, ServiceSource, read_host


def test_host_real():
    host = read_host()
    assert host.cpu_percent_per_core and all(0 <= cpu <= 100 for cpu in host.cpu_percent_per_core)
    assert host.disk_total_bytes > 0 and host.memory_total_bytes > 0
    assert host.processes > 0 and host.visible_threads > 0
    counts = [p.threads or 0 for p in host.top_processes_by_threads]
    assert counts == sorted(counts, reverse=True)


def test_docker_engine_contract():
    totals = iter([(100, 1000), (130, 1200)])
    def respond(req):
        path = req.url.path
        if path == "/version":
            body = {"ApiVersion": "1.46"}
        elif path.endswith("/containers/json"):
            assert "com.docker.compose.project=origem" in req.url.params["filters"]
            body = [{"Id": "abc"}]
        elif path.endswith("/abc/json"):
            body = {"Name": "/origem-api", "RestartCount": 2, "State": {"Status": "running", "Running": True,
                    "OOMKilled": False}, "HostConfig": {"Memory": 1000, "NanoCpus": 500000000}}
        else:
            assert path.endswith("/abc/stats") and req.url.params["stream"] == "false"
            cpu, system = next(totals)
            body = {"cpu_stats": {"cpu_usage": {"total_usage": cpu}, "system_cpu_usage": system, "online_cpus": 2},
                    "memory_stats": {"usage": 120}}
        return httpx.Response(200, json=body)

    with httpx.Client(transport=httpx.MockTransport(respond), base_url="http://docker") as client:
        source = DockerSource(client, "origem")
        assert source()[0].cpu_percent is None
        row = source()[0]
    assert (row.cpu_percent, row.cpu_limit_cores, row.memory_usage_bytes) == (30, 0.5, 120)
    assert row.memory_limit_bytes == 1000 and row.restarts == 2 and not row.oom_killed


def test_alert_edges_retention_and_service_outage():
    store = Store(threshold=80, history_size=4)
    host = read_host()
    for percent in (50, 85, 90, 40):
        store.update("host", host.model_copy(update={"memory_percent": percent}))
    assert [e.state for e in store.events(0, 20)] == ["high", "normal"]
    responses = iter([200, 503, 503, 200])
    with httpx.Client(transport=httpx.MockTransport(lambda req: httpx.Response(
        next(responses), json={"status": "ok", "uptimeSeconds": 12}))) as client:
        source = ServiceSource(client, [("catalog", "http://api/health")])
        for _ in range(4):
            store.update("services", source())
    assert store.service("catalog").uptime_seconds == 12
    assert store.event(1) is None and store.event(4).state == "down"
    assert [e.state for e in store.events(2, 9)] == ["up", "down", "up"]


def test_container_alerts_and_source_failure():
    store = Store(80)
    row = Container(id="id", name="demo", status="running", cpu_percent=None, cpu_limit_cores=None,
                    cpuset=None, memory_usage_bytes=90, memory_limit_bytes=100, restarts=0,
                    oom_killed=False, stats_available=True)
    store.update("containers", [row])
    store.update("containers", [row.model_copy(update={"restarts": 1, "oom_killed": True,
                                                       "memory_usage_bytes": 50})])
    assert [e.state for e in store.events(0, 10)] == ["running", "high", "restarted", "oom_killed", "normal"]
    store.update("containers", None, "ConnectError")
    assert store.read().containers is None and store.read().errors == {"containers": "ConnectError"}
    store.update("containers", [])
    assert store.read().errors == {} and store.events(6, 2)[0].state == "available"


def test_producer_failure_isolated_and_retried():
    store = Store()
    attempts = []
    def sometimes():
        if not attempts:
            attempts.append(1)
            raise OSError
        return []
    collector = Collector({"containers": sometimes, "services": lambda: []}, store, 0.01)
    collector.start()
    try:
        until = time.monotonic() + 3
        while time.monotonic() < until:
            snapshot = store.read()
            if snapshot.containers is not None and snapshot.services is not None:
                break
            time.sleep(0.01)
        assert store.read().containers == [] and store.read().services == []
        assert [e.state for e in store.events(0, 9)] == ["unavailable", "available"]
    finally:
        collector.close()
    assert not any(t.is_alive() for t in collector.threads)


def test_api_contract(monkeypatch):
    monkeypatch.setenv("DOCKER_SOCKET", "/nonexistent/origem.sock")
    monkeypatch.setenv("CATALOG_HEALTH_URL", "http://127.0.0.1:1/health")
    monkeypatch.setenv("RECOMMENDATION_HEALTH_URL", "http://127.0.0.1:1/health")
    monkeypatch.setenv("NETWORK_PROBE_HOST", "127.0.0.1")
    monkeypatch.setenv("NETWORK_PROBE_COUNT", "2")
    monkeypatch.setenv("NETWORK_PROBE_TIMEOUT", "0.5")
    prefix = "/api/v1/monitoring"
    with TestClient(app) as client:
        until = time.monotonic() + 12
        while time.monotonic() < until:
            snapshot = client.get(prefix + "/snapshot").json()
            if len(snapshot["sampled_at"]) >= 4:
                break
            time.sleep(0.05)
        assert snapshot["host"] and snapshot["containers"] is None and "containers" in snapshot["errors"]
        assert snapshot["network"] is not None
        assert client.get(prefix + "/network").status_code == 200
        assert client.get(prefix + "/services/catalog").json()["healthy"] is False
        assert client.get(prefix + "/services/missing").status_code == 404
        events = client.get(prefix + "/events").json()
        assert client.get(prefix + f"/events/{events[0]['id']}").json() == events[0]
        assert client.get(prefix + "/events/99999").status_code == 404
        assert client.get(prefix + "/events?limit=0").status_code == 422
        assert client.get("/health").status_code == 200
        assert prefix + "/snapshot" in client.get("/openapi.json").json()["paths"]
        assert prefix + "/network" in client.get("/openapi.json").json()["paths"]
