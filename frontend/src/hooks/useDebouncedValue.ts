'use client'

import { useEffect, useState } from 'react'

/** Devolve `value` só depois de `delayMs` sem alterações (ex.: evitar uma busca por tecla). */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value)

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs)
    return () => window.clearTimeout(timer)
  }, [value, delayMs])

  return debounced
}
