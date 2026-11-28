'use client'

import { Activity, AlertTriangle, Boxes, Cpu, History, Layers, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Badge, Container } from '@/design-system'
import { useMonitoring } from '@/hooks/useMonitoring'
import type { ContainerSample, HostSample, MonitorEvent, ServiceSample, Snapshot, Source } from '@/services/monitoringService'

const missing = 'Sem leitura'
const card = 'min-w-0 border border-border bg-surface p-5 sm:p-6'
const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })
const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'medium' })
const labels: Record<string, string> = {
  up: 'Disponível', down: 'Indisponível', available: 'Disponível', unavailable: 'Indisponível',
  high: 'Memória alta', normal: 'Memória normal', running: 'Em execução', exited: 'Encerrado',
  restarting: 'Reiniciando', restarted: 'Reiniciado', removed: 'Removido', paused: 'Pausado',
  dead: 'Inativo', created: 'Criado', oom_killed: 'Encerrado por falta de memória',
}
const kinds = { health: 'Saúde', memory: 'Memória', container: 'Container', collection: 'Coleta' }
const adverse = new Set(['high', 'down', 'unavailable', 'oom_killed', 'dead', 'exited', 'restarting'])

function metric(value: number | null, unit = '') {
  return value == null ? missing : number.format(value) + unit
}

function bytes(value: number | null) {
  if (value == null) return missing
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
  let size = value
  let unit = 0
  while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit++ }
  return metric(size, ' ' + units[unit])
}

function uptime(seconds: number | null) {
  if (seconds == null) return missing
  const minutes = Math.floor(seconds / 60)
  if (minutes < 1) return Math.floor(seconds) + ' s'
  if (minutes < 60) return minutes + ' min'
  return Math.floor(minutes / 60) + ' h ' + minutes % 60 + ' min'
}

function Section({ id, title, origin, icon: Icon, sampled, children }: {
  id: string; title: string; origin: string; icon: LucideIcon; sampled?: string; children: ReactNode
}) {
  return <section id={id} aria-labelledby={id + '-title'} className="scroll-mt-24 space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-2 border-b border-border pb-4">
      <div><h2 id={id + '-title'} className="flex items-center gap-3 text-2xl font-semibold">
        <Icon aria-hidden="true" className="size-6 text-terracota" />{title}
      </h2><p className="mt-1 text-sm text-ink-soft">{origin}</p></div>
      {sampled && <time dateTime={sampled} className="text-xs text-ink-soft">Coleta · {date.format(new Date(sampled))}</time>}
    </div>{children}
  </section>
}

function SourceState({ source, sample, failed }: { source: Source; sample: Snapshot | null; failed: boolean }) {
  const error = sample?.errors[source]
  let message = 'Aguardando a primeira amostra…'
  if (failed) message = 'Sem leitura · API de monitoramento indisponível.'
  else if (error) message = 'Sem leitura · Fonte indisponível (' + error + ').'
  return <p className={card + ' text-sm text-ink-soft'} role="status">{message}</p>
}

function Capacity({ label, used, total, percent, alert = false }: {
  label: string; used: number; total: number; percent: number; alert?: boolean
}) {
  return <div className={card}>
    <div className="flex flex-wrap items-center justify-between gap-2"><h3>{label}</h3>
      {alert && <Badge tone="terracota"><AlertTriangle size={14} /> Memória alta</Badge>}
    </div>
    <p className="my-2 text-3xl font-semibold tabular-nums">{metric(percent, '%')}</p>
    <div aria-hidden="true" className="mb-2 h-2 overflow-hidden rounded-full bg-surface-muted">
      <div className={alert ? 'h-full bg-terracota' : 'h-full bg-oliva'} style={{ width: percent + '%' }} />
    </div>
    <p className="text-sm text-ink-soft">{bytes(used)} de {bytes(total)}</p>
  </div>
}

function Host({ host, threshold }: { host: HostSample; threshold: number }) {
  return <>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <Capacity label="Memória em uso" used={host.memory_used_bytes} total={host.memory_total_bytes}
        percent={host.memory_percent} alert={host.memory_percent >= threshold} />
      <Capacity label="Disco em uso" used={host.disk_used_bytes} total={host.disk_total_bytes} percent={host.disk_percent} />
      <div className={card}><h3>Processos e threads</h3>
        <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
          <Field label="Processos">{metric(host.processes)}</Field>
          <Field label="Threads visíveis">{metric(host.visible_threads)}</Field>
        </dl>
        {host.processes_without_thread_count > 0 && <p className="mt-2 text-xs text-ink-soft">{host.processes_without_thread_count} processo(s) sem contagem de threads.</p>}
      </div>
    </div>
    <div className="grid gap-3 lg:grid-cols-[1.25fr_1fr]">
      <div className={card}><h3>CPU por núcleo lógico</h3>
        <ul className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {host.cpu_percent_per_core.map((usage, i) => <li key={i}>
            <div className="flex justify-between text-sm"><span>CPU {i}</span><span className="tabular-nums">{metric(usage, '%')}</span></div>
            <div aria-hidden="true" className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-muted">
              <div className="h-full bg-terracota" style={{ width: usage + '%' }} />
            </div></li>)}
        </ul>
      </div>
      <div className={card}><h3>Processos com mais threads</h3>
        <table className="mt-3 w-full table-fixed text-left text-sm">
          <thead className="text-ink-soft"><tr><th className="w-16 py-2">PID</th><th>Processo</th><th className="w-16 text-right">Threads</th></tr></thead>
          <tbody className="divide-y divide-border">{host.top_processes_by_threads.map(p => <tr key={p.pid}>
            <td className="py-2 tabular-nums">{p.pid}</td><td className="break-all">{p.name ?? missing}</td><td className="text-right tabular-nums">{metric(p.threads)}</td>
          </tr>)}</tbody>
        </table>
        {host.top_processes_by_threads.length === 0 && <p>Nenhum processo observado.</p>}
      </div>
    </div>
  </>
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt className="text-xs text-ink-soft">{label}</dt><dd className="mt-1 font-medium tabular-nums">{children}</dd></div>
}

function Containers({ rows, threshold }: { rows: ContainerSample[]; threshold: number }) {
  if (!rows.length) return <p className={card}>Nenhum container encontrado neste projeto Compose.</p>
  return <div className="grid gap-3 lg:grid-cols-2">{rows.map(row => {
    const high = row.memory_usage_bytes != null && row.memory_limit_bytes != null && row.memory_limit_bytes > 0 &&
      100 * row.memory_usage_bytes / row.memory_limit_bytes >= threshold
    return <article key={row.id} className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="break-all">{row.name}</h3>
        <Badge tone={row.status === 'running' ? 'oliva' : 'terracota'}>{labels[row.status] ?? row.status}</Badge></div>
      <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Field label="CPU">{metric(row.cpu_percent, '%')}</Field><Field label="Memória em uso">{bytes(row.memory_usage_bytes)}</Field>
        <Field label="Limite de memória">{bytes(row.memory_limit_bytes)}</Field><Field label="Reinícios">{metric(row.restarts)}</Field>
        <Field label="OOMKilled">{row.oom_killed ? <Badge tone="terracota">Sim</Badge> : 'Não'}</Field>
      </dl>{high && <p className="mt-3 text-sm font-semibold text-danger">Memória alta · limiar de {metric(threshold, '%')}</p>}
    </article>
  })}</div>
}

function Services({ rows }: { rows: ServiceSample[] }) {
  if (!rows.length) return <p className={card}>Nenhum serviço sondado.</p>
  return <div className="grid gap-3 md:grid-cols-2">{rows.map(row => <article key={row.name} className={card}>
    <div className="flex flex-wrap items-center justify-between gap-2"><h3>{row.name}</h3>
      <Badge tone={row.healthy ? 'oliva' : 'terracota'}>{row.healthy ? 'Disponível' : 'Indisponível'}</Badge></div>
    <dl className="mt-4 grid grid-cols-3 gap-2"><Field label="HTTP">{row.http_status ?? missing}</Field>
      <Field label="Resposta">{metric(row.latency_ms, ' ms')}</Field><Field label="Uptime">{uptime(row.uptime_seconds)}</Field></dl>
  </article>)}</div>
}

function EventList({ rows }: { rows: MonitorEvent[] }) {
  return <ol className="divide-y divide-border">{rows.map(e => <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3 text-sm">
    <time className="tabular-nums text-ink-soft" dateTime={e.timestamp}>{date.format(new Date(e.timestamp))}</time>
    <span className="min-w-0 grow break-all">{kinds[e.kind]} · <strong>{e.source}</strong></span>
    <Badge tone={adverse.has(e.state) ? 'terracota' : 'neutral'}>{labels[e.state] ?? e.state}</Badge>
  </li>)}</ol>
}

export function Monitoring() {
  const { snapshot, events } = useMonitoring()
  const sample = snapshot.value
  const history = events.value?.slice().reverse()
  return <main id="main-content" className="bg-creme-50 pb-16 pt-20">
    <div className="bg-aubergine text-creme-50"><Container className="py-9 sm:py-12">
      <h1 className="text-3xl font-semibold text-creme-50 sm:text-5xl">Monitoramento de infraestrutura</h1>
      <p role="status" className="mt-4 flex items-center gap-2 text-sm"><Activity size={18} aria-hidden="true" />
        {snapshot.failed ? 'API indisponível · tentando reconectar' : sample ? 'Coletor conectado' : 'Conectando ao coletor…'} · Atualização a cada 5 s
      </p>
    </Container></div>
    <Container className="space-y-9 pt-6">
      <nav aria-label="Seções do monitoramento" className="flex flex-wrap gap-x-5 text-sm font-semibold text-terracota-700">
        {[['#hardware', 'Hardware e SO'], ['#containers', 'Containers'], ['#servicos', 'Serviços'], ['#eventos', 'Eventos']].map(([href, label]) =>
          <a key={href} href={href} className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">{label}</a>)}
      </nav>
      <Section id="hardware" title="Hardware e sistema operacional" icon={Cpu} sampled={sample?.sampled_at.host}
        origin="Métricas do SO do coletor via psutil. No Docker Desktop, a origem é a VM Linux.">
        {sample?.host ? <Host host={sample.host} threshold={sample.memory_threshold_percent} /> : <SourceState source="host" sample={sample} failed={snapshot.failed} />}
      </Section>
      <Section id="containers" title="Containers" icon={Boxes} sampled={sample?.sampled_at.containers}
        origin="Docker Engine · containers deste projeto Compose. 100% de CPU equivale a um núcleo.">
        {sample?.containers ? <Containers rows={sample.containers} threshold={sample.memory_threshold_percent} /> : <SourceState source="containers" sample={sample} failed={snapshot.failed} />}
      </Section>
      <Section id="servicos" title="Serviços" icon={Layers} sampled={sample?.sampled_at.services}
        origin="Sondagens HTTP do coletor aos endpoints de saúde do catálogo e do recomendador.">
        {sample?.services ? <Services rows={sample.services} /> : <SourceState source="services" sample={sample} failed={snapshot.failed} />}
      </Section>
      <Section id="eventos" title="Eventos e alertas" icon={History} origin="Transições observadas pelo coletor, das mais recentes às mais antigas. Horários locais.">
        <div className={card}>{history?.length ? <>
          <EventList rows={history.slice(0, 10)} />
          {history.length > 10 && <details><summary className="cursor-pointer py-3 font-semibold text-terracota-700">Ver {history.length - 10} eventos anteriores</summary>
            <EventList rows={history.slice(10)} /></details>}
        </> : <p role="status">{events.failed ? 'Histórico indisponível. Tentando reconectar…' : history ? 'Nenhum evento registrado.' : 'Carregando histórico…'}</p>}</div>
      </Section>
    </Container>
  </main>
}
