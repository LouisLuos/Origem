export type Source = 'host' | 'containers' | 'services' | 'network'

export interface HostSample {
  cpu_percent_per_core: number[]
  memory_total_bytes: number
  memory_used_bytes: number
  memory_percent: number
  disk_total_bytes: number
  disk_used_bytes: number
  disk_percent: number
  disk_path: string
  processes: number
  visible_threads: number
  processes_without_thread_count: number
  top_processes_by_threads: { pid: number; name: string | null; threads: number | null }[]
}

export interface ContainerSample {
  id: string
  name: string
  status: string
  cpu_percent: number | null
  memory_usage_bytes: number | null
  memory_limit_bytes: number | null
  restarts: number
  oom_killed: boolean
}

export interface ServiceSample {
  name: string
  healthy: boolean
  http_status: number | null
  latency_ms: number
  uptime_seconds: number | null
}

export interface NetworkHistoryPoint {
  timestamp: string
  latency_current_ms: number | null
  latency_avg_ms: number | null
  latency_p95_ms: number | null
  jitter_ms: number | null
  packet_loss_percent: number | null
  rx_mbps: number | null
  tx_mbps: number | null
}

export interface NetworkSample {
  probe_target: string
  probe_method: 'icmp' | 'tcp_connect' | null
  probe_available: boolean
  probe_error: string | null
  probes_sent: number | null
  probes_received: number | null
  latency_current_ms: number | null
  latency_avg_ms: number | null
  latency_p95_ms: number | null
  jitter_ms: number | null
  packet_loss_percent: number | null
  interface_available: boolean
  rx_bytes_per_sec: number | null
  tx_bytes_per_sec: number | null
  rx_mbps: number | null
  tx_mbps: number | null
  packets_dropped_in: number | null
  packets_dropped_out: number | null
  errors_in: number | null
  errors_out: number | null
  interval_dropped_in: number | null
  interval_dropped_out: number | null
  interval_errors_in: number | null
  interval_errors_out: number | null
  history: NetworkHistoryPoint[]
}

export interface Snapshot {
  host: HostSample | null
  containers: ContainerSample[] | null
  services: ServiceSample[] | null
  network: NetworkSample | null
  sampled_at: Partial<Record<Source, string>>
  errors: Partial<Record<Source, string>>
  memory_threshold_percent: number
}

export interface MonitorEvent {
  id: number
  timestamp: string
  source: string
  kind: 'health' | 'memory' | 'container' | 'collection' | 'network'
  state: string
}

const MONITORING_BASE_URL = (
  process.env.NEXT_PUBLIC_MONITORING_API_URL ?? 'http://localhost:3003/api/v1/monitoring'
).replace(/\/+$/, '')

async function read<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(MONITORING_BASE_URL + path, {
    cache: 'no-store',
    signal,
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

export const readSnapshot = (signal: AbortSignal) => read<Snapshot>('/snapshot', signal)
// A janela inteira é limitada pelo coletor e continua correta quando seus IDs reiniciam.
export const readEvents = (signal: AbortSignal) => read<MonitorEvent[]>('/events?after=0&limit=256', signal)
