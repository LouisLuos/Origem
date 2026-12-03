from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class Process(BaseModel):
    pid: int
    name: str | None
    threads: int | None


class Host(BaseModel):
    cpu_percent_per_core: list[float]
    memory_total_bytes: int
    memory_used_bytes: int
    memory_percent: float
    disk_total_bytes: int
    disk_used_bytes: int
    disk_percent: float
    disk_path: str
    disk_read_bytes: int | None
    disk_write_bytes: int | None
    processes: int
    visible_threads: int
    processes_without_thread_count: int
    top_processes_by_threads: list[Process]


class Container(BaseModel):
    id: str
    name: str
    status: str
    cpu_percent: float | None
    cpu_limit_cores: float | None
    cpuset: str | None
    memory_usage_bytes: int | None
    memory_limit_bytes: int | None
    restarts: int
    oom_killed: bool
    stats_available: bool


class Service(BaseModel):
    name: str
    healthy: bool
    http_status: int | None
    latency_ms: float
    uptime_seconds: float | None


class NetworkHistoryPoint(BaseModel):
    timestamp: datetime
    latency_current_ms: float | None
    latency_avg_ms: float | None
    latency_p95_ms: float | None
    jitter_ms: float | None
    packet_loss_percent: float | None
    rx_mbps: float | None
    tx_mbps: float | None


class NetworkSample(BaseModel):
    probe_target: str
    probe_method: Literal["icmp", "tcp_connect"] | None = None
    probe_available: bool
    probe_error: str | None = None
    probes_sent: int | None = None
    probes_received: int | None = None
    latency_current_ms: float | None = None
    latency_avg_ms: float | None = None
    latency_p95_ms: float | None = None
    jitter_ms: float | None = None
    packet_loss_percent: float | None = None
    interface_available: bool
    rx_bytes_per_sec: float | None = None
    tx_bytes_per_sec: float | None = None
    rx_mbps: float | None = None
    tx_mbps: float | None = None
    packets_dropped_in: int | None = None
    packets_dropped_out: int | None = None
    errors_in: int | None = None
    errors_out: int | None = None
    interval_dropped_in: int | None = None
    interval_dropped_out: int | None = None
    interval_errors_in: int | None = None
    interval_errors_out: int | None = None
    history: list[NetworkHistoryPoint] = Field(default_factory=list)


class Snapshot(BaseModel):
    host: Host | None = None
    containers: list[Container] | None = None
    services: list[Service] | None = None
    network: NetworkSample | None = None
    sampled_at: dict[str, datetime] = Field(default_factory=dict)
    errors: dict[str, str] = Field(default_factory=dict)
    memory_threshold_percent: float


class Event(BaseModel):
    id: int
    timestamp: datetime
    source: str
    kind: Literal["health", "memory", "container", "collection", "network"]
    state: str
