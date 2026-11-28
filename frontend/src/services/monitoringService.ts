export type Source = 'host' | 'containers' | 'services'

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

export interface Snapshot {
  host: HostSample | null
  containers: ContainerSample[] | null
  services: ServiceSample[] | null
  sampled_at: Partial<Record<Source, string>>
  errors: Partial<Record<Source, string>>
  memory_threshold_percent: number
}

export interface MonitorEvent {
  id: number
  timestamp: string
  source: string
  kind: 'health' | 'memory' | 'container' | 'collection'
  state: string
}

async function read<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch('http://localhost:3003/api/v1/monitoring' + path, {
    cache: 'no-store', signal,
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

export const readSnapshot = (signal: AbortSignal) => read<Snapshot>('/snapshot', signal)
// A janela inteira é limitada pelo coletor e continua correta quando seus IDs reiniciam.
export const readEvents = (signal: AbortSignal) => read<MonitorEvent[]>('/events?after=0&limit=256', signal)
