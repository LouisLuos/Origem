"""Coleta real de métricas de rede: latência, jitter, perda de pacotes, vazão e erros de interface.

Separa explicitamente:
- Sondas reais de rede (ICMP via `ping` com fallback para handshake TCP real): latência
  (atual, média, P95), jitter e perda de pacotes.
- Contadores reais de interface do SO (`psutil.net_io_counters`): vazão RX/TX (bytes/s e Mbps),
  pacotes descartados e erros de interface.
- Nunca inventa valores e nunca representa ausência de medição como zero.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
import os
import platform
import re
import socket
import subprocess
import time
from typing import Callable

from .algorithms import merge_sort
from .structures import Queue

try:
    from .models import NetworkHistoryPoint, NetworkSample
except ModuleNotFoundError:  # pragma: no cover - permite execução/testes puros sem pydantic
    @dataclass
    class NetworkHistoryPoint:  # type: ignore[no-redef]
        timestamp: datetime
        latency_current_ms: float | None
        latency_avg_ms: float | None
        latency_p95_ms: float | None
        jitter_ms: float | None
        packet_loss_percent: float | None
        rx_mbps: float | None
        tx_mbps: float | None

    @dataclass
    class NetworkSample:  # type: ignore[no-redef]
        probe_target: str
        probe_method: str | None = None
        probe_available: bool = False
        probe_error: str | None = None
        probes_sent: int | None = None
        probes_received: int | None = None
        latency_current_ms: float | None = None
        latency_avg_ms: float | None = None
        latency_p95_ms: float | None = None
        jitter_ms: float | None = None
        packet_loss_percent: float | None = None
        interface_available: bool = False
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
        history: list[NetworkHistoryPoint] = field(default_factory=list)

try:
    import psutil
except ModuleNotFoundError:  # pragma: no cover - permite testes puros sem psutil
    psutil = None  # type: ignore[assignment]


_RTT_PATTERNS = (
    # Linux/macOS: time=12.4 ms | Windows EN: time=12ms / time<1ms | Windows PT: tempo=12ms / tempo<1ms
    re.compile(r"(?:time|tempo)\s*=\s*([0-9]+(?:[.,][0-9]+)?)\s*ms", re.IGNORECASE),
    re.compile(r"(?:time|tempo)\s*<\s*1\s*ms", re.IGNORECASE),
)
_LOSS_PATTERN = re.compile(r"\((\d+(?:[.,]\d+)?)%\s*(?:packet\s+)?(?:loss|perda)\)", re.IGNORECASE)
_SENT_RECV_PATTERNS = (
    # Linux: 4 packets transmitted, 4 received
    re.compile(r"(\d+)\s+packets?\s+transmitted,\s*(\d+)\s+(?:packets?\s+)?received", re.IGNORECASE),
    # Windows PT: Enviados = 4, Recebidos = 4
    re.compile(r"Enviados\s*=\s*(\d+),\s*Recebidos\s*=\s*(\d+)", re.IGNORECASE),
    # Windows EN: Sent = 4, Received = 4
    re.compile(r"Sent\s*=\s*(\d+),\s*Received\s*=\s*(\d+)", re.IGNORECASE),
)


def compute_throughput(
    current_rx: int,
    current_tx: int,
    previous_rx: int | None,
    previous_tx: int | None,
    elapsed_seconds: float | None,
) -> tuple[float | None, float | None, float | None, float | None]:
    """Calcula vazão RX/TX em bytes/s e Mbps a partir do delta real de contadores.

    Retorna (None, None, None, None) quando não há amostra anterior, intervalo inválido
    ou reinício/regressão de contador do SO.
    """
    if (
        previous_rx is None
        or previous_tx is None
        or elapsed_seconds is None
        or elapsed_seconds <= 0
    ):
        return None, None, None, None
    if current_rx < previous_rx or current_tx < previous_tx:
        return None, None, None, None

    rx_bps = round((current_rx - previous_rx) / elapsed_seconds, 2)
    tx_bps = round((current_tx - previous_tx) / elapsed_seconds, 2)
    rx_mbps = round((rx_bps * 8.0) / 1_000_000.0, 4)
    tx_mbps = round((tx_bps * 8.0) / 1_000_000.0, 4)
    return rx_bps, tx_bps, rx_mbps, tx_mbps


def compute_counter_delta(current: int | None, previous: int | None) -> int | None:
    """Delta seguro de contador cumulativo; retorna None se ausente ou reiniciado."""
    if current is None or previous is None or current < previous:
        return None
    return current - previous


def compute_latency_stats(samples_ms: list[float]) -> tuple[float | None, float | None, float | None]:
    """Retorna (atual, média, P95) em ms sobre medições válidas. Nunca inventa zero."""
    if not samples_ms:
        return None, None, None
    current = round(samples_ms[-1], 3)
    avg = round(sum(samples_ms) / len(samples_ms), 3)
    ordered = list(samples_ms)
    merge_sort(ordered)
    # P95 por interpolação linear sobre o vetor ordenado (método C=1, padrão estatístico)
    if len(ordered) == 1:
        p95 = ordered[0]
    else:
        pos = 0.95 * (len(ordered) - 1)
        lo = int(pos)
        hi = min(lo + 1, len(ordered) - 1)
        frac = pos - lo
        p95 = ordered[lo] + frac * (ordered[hi] - ordered[lo])
    return current, avg, round(p95, 3)


def compute_jitter(samples_ms: list[float]) -> float | None:
    """Calcula jitter médio (ms) pela média das diferenças absolutas entre RTTs consecutivos.

    Requer pelo menos 2 medições válidas; caso contrário retorna None.
    """
    if len(samples_ms) < 2:
        return None
    diffs = [abs(samples_ms[i] - samples_ms[i - 1]) for i in range(1, len(samples_ms))]
    return round(sum(diffs) / len(diffs), 3)


def compute_packet_loss_percent(sent: int, received: int) -> float | None:
    """Percentual real de perda de pacotes nas sondas enviadas."""
    if sent <= 0 or received < 0 or received > sent:
        return None
    return round(100.0 * (sent - received) / sent, 2)


def parse_ping_output(output: str, expected_count: int) -> tuple[list[float], int | None, int | None, float | None]:
    """Extrai RTTs individuais (ms), enviados, recebidos e perda (%) da saída real do `ping`."""
    rtts: list[float] = []
    for line in output.splitlines():
        match_num = _RTT_PATTERNS[0].search(line)
        if match_num:
            rtts.append(float(match_num.group(1).replace(",", ".")))
            continue
        if _RTT_PATTERNS[1].search(line):
            # Windows reporta "<1ms" quando RTT real está abaixo de 1 ms; registra 0.5 ms como limite técnico observável
            rtts.append(0.5)

    sent: int | None = None
    received: int | None = None
    for pat in _SENT_RECV_PATTERNS:
        m = pat.search(output)
        if m:
            sent = int(m.group(1))
            received = int(m.group(2))
            break

    loss_percent: float | None = None
    if sent is not None and received is not None:
        loss_percent = compute_packet_loss_percent(sent, received)
    else:
        loss_match = _LOSS_PATTERN.search(output)
        if loss_match:
            loss_percent = round(float(loss_match.group(1).replace(",", ".")), 2)
            sent = expected_count
            received = max(0, round(expected_count * (1.0 - loss_percent / 100.0)))

    return rtts, sent, received, loss_percent


def probe_icmp(host: str, count: int = 4, timeout_s: float = 1.5) -> dict:
    """Executa sondagem ICMP real via binário `ping` do sistema operacional."""
    is_windows = platform.system().lower().startswith("win")
    if is_windows:
        cmd = ["ping", "-n", str(count), "-w", str(max(200, int(timeout_s * 1000))), host]
    else:
        cmd = ["ping", "-c", str(count), "-W", str(max(1, int(round(timeout_s)))), host]

    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=False,
            timeout=max(5.0, count * timeout_s + 3.0),
            check=False,
        )
    except (FileNotFoundError, PermissionError, OSError) as exc:
        return {"supported": False, "error": type(exc).__name__}
    except subprocess.TimeoutExpired:
        return {
            "supported": True,
            "method": "icmp",
            "rtts": [],
            "sent": count,
            "received": 0,
            "loss_percent": 100.0,
            "error": "TimeoutExpired",
        }

    stdout_text = (proc.stdout or b"").decode("utf-8", errors="replace")
    stderr_text = (proc.stderr or b"").decode("utf-8", errors="replace")
    combined = f"{stdout_text}\n{stderr_text}"
    if "operation not permitted" in combined.lower() or "permission denied" in combined.lower():
        return {"supported": False, "error": "PermissionDenied"}

    rtts, sent, received, loss_percent = parse_ping_output(combined, count)
    if sent is None and not rtts:
        return {"supported": False, "error": "PingOutputUnparseable"}

    return {
        "supported": True,
        "method": "icmp",
        "rtts": rtts,
        "sent": sent if sent is not None else count,
        "received": received if received is not None else len(rtts),
        "loss_percent": loss_percent,
        "error": None,
    }


def probe_tcp_rtt(host: str, port: int = 443, count: int = 4, timeout_s: float = 1.5) -> dict:
    """Fallback real via handshake TCP (`socket.create_connection`) quando ICMP não é permitido."""
    rtts: list[float] = []
    received = 0
    last_error: str | None = None
    for _ in range(count):
        started = time.perf_counter()
        try:
            with socket.create_connection((host, port), timeout=timeout_s):
                elapsed_ms = round((time.perf_counter() - started) * 1000.0, 3)
                rtts.append(elapsed_ms)
                received += 1
        except OSError as exc:
            last_error = type(exc).__name__

    # Falhas de handshake TCP não equivalem a perda real de pacotes ICMP;
    # mantemos packet_loss_percent como None no fallback TCP.
    return {
        "supported": True,
        "method": "tcp_connect",
        "rtts": rtts,
        "sent": count,
        "received": received,
        "loss_percent": None,
        "error": last_error if received == 0 else None,
    }


def default_net_io_reader():
    if psutil is None:
        return None
    return psutil.net_io_counters(nowrap=False)


class NetworkSource:
    """Coletor real de métricas de rede com janela deslizante de RTTs e histórico."""

    def __init__(
        self,
        probe_host: str | None = None,
        probe_port: int | None = None,
        probe_count: int = 4,
        probe_timeout_s: float = 1.5,
        window_size: int = 40,
        history_size: int = 30,
        net_io_reader: Callable[[], object | None] | None = None,
        icmp_prober: Callable[[str, int, float], dict] | None = None,
        tcp_prober: Callable[[str, int, int, float], dict] | None = None,
        clock: Callable[[], float] | None = None,
    ) -> None:
        self.probe_host = probe_host or os.getenv("NETWORK_PROBE_HOST", "1.1.1.1")
        self.probe_port = probe_port or int(os.getenv("NETWORK_PROBE_TCP_PORT", "443"))
        self.probe_count = max(1, int(probe_count))
        self.probe_timeout_s = max(0.2, float(probe_timeout_s))
        self.window_size = max(4, int(window_size))
        self.history_size = max(2, int(history_size))

        self._read_net_io = net_io_reader or default_net_io_reader
        self._icmp_prober = icmp_prober or probe_icmp
        self._tcp_prober = tcp_prober or probe_tcp_rtt
        self._clock = clock or time.monotonic

        self._rtt_window = Queue()
        self._history = Queue()
        self._prev_io = None
        self._prev_io_time: float | None = None

    def _push_rtt(self, value_ms: float) -> None:
        if len(self._rtt_window) == self.window_size:
            self._rtt_window.get()
        self._rtt_window.put(value_ms)

    def _push_history(self, point: NetworkHistoryPoint) -> None:
        if len(self._history) == self.history_size:
            self._history.get()
        self._history.put(point)

    def __call__(self) -> NetworkSample:
        now_utc = datetime.now(timezone.utc)
        now_mono = self._clock()

        # 1. Contadores de interface do SO (vazão RX/TX, descartes e erros)
        io_counters = None
        interface_available = False
        rx_bps = tx_bps = rx_mbps = tx_mbps = None
        dropin = dropout = errin = errout = None
        delta_dropin = delta_dropout = delta_errin = delta_errout = None

        try:
            io_counters = self._read_net_io()
        except Exception:
            io_counters = None

        if io_counters is not None:
            interface_available = True
            curr_rx = int(getattr(io_counters, "bytes_recv"))
            curr_tx = int(getattr(io_counters, "bytes_sent"))
            dropin = int(getattr(io_counters, "dropin"))
            dropout = int(getattr(io_counters, "dropout"))
            errin = int(getattr(io_counters, "errin"))
            errout = int(getattr(io_counters, "errout"))

            if self._prev_io is not None and self._prev_io_time is not None:
                dt = now_mono - self._prev_io_time
                rx_bps, tx_bps, rx_mbps, tx_mbps = compute_throughput(
                    curr_rx,
                    curr_tx,
                    int(getattr(self._prev_io, "bytes_recv")),
                    int(getattr(self._prev_io, "bytes_sent")),
                    dt,
                )
                delta_dropin = compute_counter_delta(dropin, int(getattr(self._prev_io, "dropin")))
                delta_dropout = compute_counter_delta(dropout, int(getattr(self._prev_io, "dropout")))
                delta_errin = compute_counter_delta(errin, int(getattr(self._prev_io, "errin")))
                delta_errout = compute_counter_delta(errout, int(getattr(self._prev_io, "errout")))

            self._prev_io = io_counters
            self._prev_io_time = now_mono

        # 2. Sondas reais de rede (ICMP primeiro; fallback TCP handshake se ICMP indisponível)
        probe = self._icmp_prober(self.probe_host, self.probe_count, self.probe_timeout_s)
        if not probe.get("supported"):
            probe = self._tcp_prober(
                self.probe_host, self.probe_port, self.probe_count, self.probe_timeout_s
            )

        rtts: list[float] = list(probe.get("rtts") or [])
        for rtt in rtts:
            self._push_rtt(rtt)

        window_values = list(self._rtt_window)
        # Se a rajada atual não teve nenhuma resposta, latência atual é None (não reutiliza valor antigo como atual)
        latency_current = round(rtts[-1], 3) if rtts else None
        _, latency_avg, latency_p95 = compute_latency_stats(window_values)
        # Jitter calculado prioritariamente sobre a rajada atual (>=2 RTTs) ou sobre a janela acumulada
        jitter_ms = compute_jitter(rtts) if len(rtts) >= 2 else compute_jitter(window_values)

        sent = probe.get("sent")
        received = probe.get("received")
        packet_loss = probe.get("loss_percent")
        probe_available = bool(probe.get("supported")) and (received is not None and received > 0)
        probe_method = probe.get("method")
        probe_error = probe.get("error")

        point = NetworkHistoryPoint(
            timestamp=now_utc,
            latency_current_ms=latency_current,
            latency_avg_ms=latency_avg,
            latency_p95_ms=latency_p95,
            jitter_ms=jitter_ms,
            packet_loss_percent=packet_loss,
            rx_mbps=rx_mbps,
            tx_mbps=tx_mbps,
        )
        self._push_history(point)

        return NetworkSample(
            probe_target=self.probe_host,
            probe_method=probe_method,
            probe_available=probe_available,
            probe_error=probe_error,
            probes_sent=sent,
            probes_received=received,
            latency_current_ms=latency_current,
            latency_avg_ms=latency_avg,
            latency_p95_ms=latency_p95,
            jitter_ms=jitter_ms,
            packet_loss_percent=packet_loss,
            interface_available=interface_available,
            rx_bytes_per_sec=rx_bps,
            tx_bytes_per_sec=tx_bps,
            rx_mbps=rx_mbps,
            tx_mbps=tx_mbps,
            packets_dropped_in=dropin,
            packets_dropped_out=dropout,
            errors_in=errin,
            errors_out=errout,
            interval_dropped_in=delta_dropin,
            interval_dropped_out=delta_dropout,
            interval_errors_in=delta_errin,
            interval_errors_out=delta_errout,
            history=list(self._history),
        )
