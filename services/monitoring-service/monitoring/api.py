import os
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware

from .collector import Collector, Store
from .models import Event, NetworkSample, Service, Snapshot
from .network import NetworkSource
from .sources import DockerSource, ServiceSource, read_host


def _cors_origins() -> list[str]:
    raw = os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
    return [origin.strip() for origin in raw.split(",") if origin.strip()]


@asynccontextmanager
async def lifespan(app):
    socket_path = os.getenv("DOCKER_SOCKET", "/var/run/docker.sock")
    docker_enabled = os.getenv("ENABLE_DOCKER_MONITOR", "true").lower() not in {"0", "false", "no"}
    targets = [
        ("catalog", os.getenv("CATALOG_HEALTH_URL", "http://localhost:3001/api/v1/health")),
        ("recommendation", os.getenv("RECOMMENDATION_HEALTH_URL", "http://localhost:3002/health")),
    ]
    with httpx.Client(timeout=3, trust_env=False) as http, httpx.Client(
        transport=httpx.HTTPTransport(uds=socket_path), base_url="http://docker", timeout=4
    ) as engine:
        store = Store(float(os.getenv("MEMORY_ALERT_PERCENT", "85")))

        docker_source = DockerSource(engine, os.getenv("MONITOR_PROJECT", "origem"))

        def safe_containers():
            if not docker_enabled or not os.path.exists(socket_path):
                raise FileNotFoundError("DockerSocketUnavailable")
            return docker_source()

        network_source = NetworkSource(
            probe_host=os.getenv("NETWORK_PROBE_HOST", "1.1.1.1"),
            probe_port=int(os.getenv("NETWORK_PROBE_TCP_PORT", "443")),
            probe_count=int(os.getenv("NETWORK_PROBE_COUNT", "4")),
            probe_timeout_s=float(os.getenv("NETWORK_PROBE_TIMEOUT", "1.5")),
        )
        sources = {
            "host": read_host,
            "containers": safe_containers,
            "services": ServiceSource(http, targets),
            "network": network_source,
        }
        collector = Collector(sources, store, float(os.getenv("SAMPLE_SECONDS", "5")))
        app.state.store = store
        collector.start()
        try:
            yield
        finally:
            collector.close()


app = FastAPI(title="Origem Monitoramento", version="1.1", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins(),
    allow_methods=["GET"],
    allow_headers=["*"],
)


def _require_monitoring_token(request: Request) -> None:
    expected = os.getenv("MONITORING_API_TOKEN", "").strip()
    if not expected:
        return
    provided = request.headers.get("x-monitoring-token", "").strip()
    if not provided:
        auth = request.headers.get("authorization", "")
        if auth.lower().startswith("bearer "):
            provided = auth[7:].strip()
    if provided != expected:
        raise HTTPException(401, "Token de monitoramento inválido ou ausente")


@app.get("/health")
def health():
    """Disponibilidade da API do coletor. Falhas das fontes constam no snapshot."""
    return {"status": "ok"}


@app.get("/api/v1/monitoring/snapshot", response_model=Snapshot)
def snapshot(request: Request):
    """Última tentativa de cada fonte. Datas UTC; null indica ausência de medição."""
    _require_monitoring_token(request)
    return request.app.state.store.read()


@app.get("/api/v1/monitoring/events", response_model=list[Event])
def events(request: Request, after: int = Query(0, ge=0), limit: int = Query(100, ge=1, le=256)):
    """Eventos em ordem crescente de ID, posteriores ao cursor after."""
    _require_monitoring_token(request)
    return request.app.state.store.events(after, limit)


@app.get("/api/v1/monitoring/events/{event_id}", response_model=Event)
def event(event_id: int, request: Request):
    """Consulta um evento ainda retido."""
    _require_monitoring_token(request)
    result = request.app.state.store.event(event_id)
    if result is None:
        raise HTTPException(404, "Evento ausente ou expirado")
    return result


@app.get("/api/v1/monitoring/services/{name}", response_model=Service)
def service(name: str, request: Request):
    """Consulta a última sondagem de catalog ou recommendation."""
    _require_monitoring_token(request)
    try:
        result = request.app.state.store.service(name)
    except LookupError:
        raise HTTPException(503, "Fonte sem amostra disponível")
    if result is None:
        raise HTTPException(404, "Serviço desconhecido")
    return result


@app.get("/api/v1/monitoring/network", response_model=NetworkSample)
def network(request: Request):
    """Consulta a última amostra real de rede (latência, vazão, perda de pacotes, jitter e erros)."""
    _require_monitoring_token(request)
    result = request.app.state.store.network()
    if result is None:
        raise HTTPException(503, "Fonte de rede sem amostra disponível")
    return result
