"""Testes das métricas reais de rede: latência, vazão, perda, jitter, resets e fallbacks."""
from __future__ import annotations

from pathlib import Path
import sys
from types import SimpleNamespace

SERVICE_ROOT = Path(__file__).resolve().parent.parent
SERVICES_DIR = SERVICE_ROOT.parent
for p in (SERVICE_ROOT, SERVICES_DIR):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from monitoring.network import (  # noqa: E402
    NetworkSource,
    compute_counter_delta,
    compute_jitter,
    compute_latency_stats,
    compute_packet_loss_percent,
    compute_throughput,
    parse_ping_output,
)


def _io(rx: int, tx: int, dropin: int = 0, dropout: int = 0, errin: int = 0, errout: int = 0):
    return SimpleNamespace(
        bytes_recv=rx,
        bytes_sent=tx,
        dropin=dropin,
        dropout=dropout,
        errin=errin,
        errout=errout,
    )


def test_calculo_vazao_e_contadores_reiniciados():
    # Primeira amostra (sem anterior) -> None, nunca zero inventado
    assert compute_throughput(1000, 500, None, None, None) == (None, None, None, None)
    # Intervalo inválido -> None
    assert compute_throughput(2000, 1000, 1000, 500, 0.0) == (None, None, None, None)
    # Delta real: 1_250_000 bytes em 5s = 250_000 B/s = 2.0 Mbps
    rx_bps, tx_bps, rx_mbps, tx_mbps = compute_throughput(
        current_rx=2_250_000,
        current_tx=625_000,
        previous_rx=1_000_000,
        previous_tx=0,
        elapsed_seconds=5.0,
    )
    assert rx_bps == 250_000.0
    assert tx_bps == 125_000.0
    assert rx_mbps == 2.0
    assert tx_mbps == 1.0

    # Contador reiniciado (atual < anterior) -> None
    assert compute_throughput(500, 200, 50_000, 10_000, 5.0) == (None, None, None, None)
    assert compute_counter_delta(3, 10) is None
    assert compute_counter_delta(15, 10) == 5
    assert compute_counter_delta(15, None) is None


def test_calculo_latencia_e_jitter():
    # Ausência de amostras -> None
    assert compute_latency_stats([]) == (None, None, None)
    assert compute_jitter([]) is None
    # Apenas 1 amostra: latência existe, mas jitter exige >= 2 medições consecutivas
    assert compute_latency_stats([12.5]) == (12.5, 12.5, 12.5)
    assert compute_jitter([12.5]) is None

    # Múltiplas amostras: atual, média e P95
    amostras = [10.0, 20.0, 15.0, 30.0, 25.0]
    atual, media, p95 = compute_latency_stats(amostras)
    assert atual == 25.0
    assert media == 20.0
    assert p95 == 29.0  # pos = 0.95 * 4 = 3.8 -> 25 + 0.8 * (30 - 25) = 29.0

    # Jitter = média de |20-10|, |15-20|, |30-15|, |25-30| = (10 + 5 + 15 + 5) / 4 = 8.75
    assert compute_jitter(amostras) == 8.75


def test_calculo_perda_e_parser_ping_linux_e_windows():
    assert compute_packet_loss_percent(4, 4) == 0.0
    assert compute_packet_loss_percent(4, 3) == 25.0
    assert compute_packet_loss_percent(4, 0) == 100.0
    assert compute_packet_loss_percent(0, 0) is None

    linux_out = """
    PING 1.1.1.1 (1.1.1.1) 56(84) bytes of data.
    64 bytes from 1.1.1.1: icmp_seq=1 ttl=57 time=14.2 ms
    64 bytes from 1.1.1.1: icmp_seq=2 ttl=57 time=16.8 ms
    64 bytes from 1.1.1.1: icmp_seq=4 ttl=57 time=15.0 ms

    --- 1.1.1.1 ping statistics ---
    4 packets transmitted, 3 received, 25% packet loss, time 3005ms
    """
    rtts, sent, recv, loss = parse_ping_output(linux_out, 4)
    assert rtts == [14.2, 16.8, 15.0]
    assert (sent, recv, loss) == (4, 3, 25.0)

    win_pt_out = """
    Disparando 1.1.1.1 com 32 bytes de dados:
    Resposta de 1.1.1.1: bytes=32 tempo=18ms TTL=56
    Resposta de 1.1.1.1: bytes=32 tempo=22ms TTL=56
    Esgotado o tempo limite do pedido.
    Resposta de 1.1.1.1: bytes=32 tempo=20ms TTL=56

    Estatísticas do Ping para 1.1.1.1:
        Pacotes: Enviados = 4, Recebidos = 3, Perdidos = 1 (25% de perda),
    """
    rtts_w, sent_w, recv_w, loss_w = parse_ping_output(win_pt_out, 4)
    assert rtts_w == [18.0, 22.0, 20.0]
    assert (sent_w, recv_w, loss_w) == (4, 3, 25.0)


def test_network_source_ciclo_completo_reset_e_separacao_erros():
    clock_ticks = iter([100.0, 105.0, 110.0])
    io_samples = iter([
        _io(rx=1_000_000, tx=500_000, dropin=2, dropout=1, errin=0, errout=0),
        _io(rx=2_250_000, tx=1_125_000, dropin=5, dropout=1, errin=1, errout=0),
        # Simula reinício de contadores na 3ª amostra (valores menores)
        _io(rx=100, tx=50, dropin=0, dropout=0, errin=0, errout=0),
    ])
    probes = iter([
        {"supported": True, "method": "icmp", "rtts": [10.0, 12.0, 14.0, 12.0], "sent": 4, "received": 4, "loss_percent": 0.0, "error": None},
        {"supported": True, "method": "icmp", "rtts": [15.0, 25.0, 20.0], "sent": 4, "received": 3, "loss_percent": 25.0, "error": None},
        {"supported": True, "method": "icmp", "rtts": [], "sent": 4, "received": 0, "loss_percent": 100.0, "error": "TimeoutExpired"},
    ])
    src = NetworkSource(
        probe_host="1.1.1.1",
        net_io_reader=lambda: next(io_samples),
        icmp_prober=lambda h, c, t: next(probes),
        clock=lambda: next(clock_ticks),
    )

    # 1ª coleta: vazão é None (sem amostra anterior), sondas válidas
    s1 = src()
    assert s1.interface_available is True
    assert s1.rx_bytes_per_sec is None and s1.tx_mbps is None
    assert s1.probe_available is True and s1.probe_method == "icmp"
    assert s1.packet_loss_percent == 0.0
    assert s1.latency_current_ms == 12.0
    assert s1.jitter_ms == 2.0
    assert len(s1.history) == 1

    # 2ª coleta: vazão calculada em 5s, perda 25%, erros/descartes de interface separados
    s2 = src()
    assert s2.rx_mbps == 2.0 and s2.tx_mbps == 1.0
    assert s2.packet_loss_percent == 25.0
    assert s2.packets_dropped_in == 5 and s2.interval_dropped_in == 3
    assert s2.errors_in == 1 and s2.interval_errors_in == 1
    assert len(s2.history) == 2

    # 3ª coleta: contador reiniciado -> vazão e deltas viram None; perda 100% -> latency_current_ms None
    s3 = src()
    assert s3.rx_bytes_per_sec is None and s3.interval_dropped_in is None
    assert s3.probe_available is False
    assert s3.packet_loss_percent == 100.0
    assert s3.latency_current_ms is None
    assert s3.probe_error == "TimeoutExpired"


def test_network_source_fallback_tcp_e_ausencia_interface():
    src = NetworkSource(
        probe_host="1.1.1.1",
        probe_port=443,
        net_io_reader=lambda: None,
        icmp_prober=lambda h, c, t: {"supported": False, "error": "PermissionDenied"},
        tcp_prober=lambda h, p, c, t: {
            "supported": True,
            "method": "tcp_connect",
            "rtts": [21.0, 23.0, 22.0, 24.0],
            "sent": 4,
            "received": 4,
            "loss_percent": None,
            "error": None,
        },
    )
    sample = src()
    assert sample.interface_available is False
    assert sample.rx_bytes_per_sec is None and sample.packets_dropped_in is None
    assert sample.probe_available is True
    assert sample.probe_method == "tcp_connect"
    assert sample.packet_loss_percent is None
    assert sample.latency_current_ms == 24.0
    assert sample.jitter_ms == 1.667


if __name__ == "__main__":
    fns = [
        test_calculo_vazao_e_contadores_reiniciados,
        test_calculo_latencia_e_jitter,
        test_calculo_perda_e_parser_ping_linux_e_windows,
        test_network_source_ciclo_completo_reset_e_separacao_erros,
        test_network_source_fallback_tcp_e_ausencia_interface,
    ]
    for fn in fns:
        fn()
        print(f"PASS: {fn.__name__}")
    print(f"ALL {len(fns)} NETWORK TESTS PASSED")

