'use client'

import { useEffect, useState } from 'react'
import { readEvents, readSnapshot, type MonitorEvent, type Snapshot } from '@/services/monitoringService'

function usePolling<T>(read: (signal: AbortSignal) => Promise<T>) {
  const [value, setValue] = useState<T | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const lifetime = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(8000)])
        const next = await read(signal)
        if (!lifetime.signal.aborted) {
          setValue(next)
          setFailed(false)
        }
      } catch {
        if (!lifetime.signal.aborted) {
          setValue(null)
          setFailed(true)
        }
      } finally {
        if (!lifetime.signal.aborted) timer = setTimeout(poll, 5000)
      }
    }
    void poll()
    return () => {
      lifetime.abort()
      clearTimeout(timer)
    }
  }, [read])
  return { value, failed }
}

export function useMonitoring() {
  return { snapshot: usePolling<Snapshot>(readSnapshot), events: usePolling<MonitorEvent[]>(readEvents) }
}
