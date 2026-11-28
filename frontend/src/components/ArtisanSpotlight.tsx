'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Search } from 'lucide-react'
import { Container, Input, SectionHeading } from '@/design-system'
import type { Artisan } from '@/services/artisanService'
import { ARTISAN_FALLBACK_IMAGE, isAiArtisanIllustration } from '@/utils/productMedia'
import { matchesSearch } from '@/utils/text'
import { useArtisans } from '@/context/ArtisanContext'
import { ErrorBlock, LoadingBlock } from './AsyncState'

const INITIAL_VISIBLE = 3

/**
 * Ordena primeiro um representante de cada técnica distinta (mantendo a ordem relativa)
 * para que a vitrine inicial de 3 cards exiba ofícios e imagens diferentes.
 */
function prioritizeDistinctTechniques(items: Artisan[]): Artisan[] {
  const seen = new Set<string>()
  const primary: Artisan[] = []
  const remaining: Artisan[] = []

  for (const item of items) {
    const key = item.technique.trim().toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      primary.push(item)
    } else {
      remaining.push(item)
    }
  }

  return [...primary, ...remaining]
}

export function ArtisanSpotlight() {
  const { artisans, status, error, reload } = useArtisans()
  const [query, setQuery] = useState('')
  const [showAll, setShowAll] = useState(false)
  const [failedPhotos, setFailedPhotos] = useState<Record<string, string>>({})

  const hasQuery = query.trim().length > 0
  const filteredArtisans = artisans.filter((artisan) => matchesSearch(query, [artisan.name, artisan.hub, artisan.technique]))
  const orderedArtisans = hasQuery ? filteredArtisans : prioritizeDistinctTechniques(filteredArtisans)
  const visibleArtisans = hasQuery || showAll ? orderedArtisans : orderedArtisans.slice(0, INITIAL_VISIBLE)

  return (
    <section id="artesaos" className="py-16 sm:py-20">
      <Container className="flex flex-col gap-10">
        <SectionHeading
          title="Mestres e mestras do artesanato pernambucano"
          description="Quem transforma técnica e tradição em arte."
          align="center"
        />

        <div className="mx-auto w-full max-w-xl">
          <div className="relative">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft" aria-hidden="true" />
            <Input
              label="Buscar artesãos"
              hideLabel
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Busque por nome, técnica ou região"
              className="pl-11"
            />
          </div>
        </div>

        {status === 'loading' && <LoadingBlock label="Carregando artesãos…" />}
        {status === 'error' && <ErrorBlock message={error} onRetry={reload} />}

        {status === 'ready' && orderedArtisans.length === 0 && (
          <p className="py-8 text-center text-sm text-ink-soft">Nenhum artesão encontrado para essa busca.</p>
        )}

        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {visibleArtisans.map((artisan) => {
            const activeSrc = failedPhotos[artisan.id] === artisan.photoUrl ? ARTISAN_FALLBACK_IMAGE : artisan.photoUrl
            const showAiBadge =
              isAiArtisanIllustration(activeSrc, artisan.photoAlt) && activeSrc !== ARTISAN_FALLBACK_IMAGE

            return (
              <Link key={artisan.id} href={`/artesaos/${artisan.id}`} className="flex cursor-pointer flex-col">
                <div className="relative overflow-hidden bg-surface-muted">
                  <img
                    src={activeSrc}
                    alt={artisan.photoAlt}
                    loading="lazy"
                    onError={() => {
                      if (activeSrc !== ARTISAN_FALLBACK_IMAGE) {
                        setFailedPhotos((prev) => ({ ...prev, [artisan.id]: artisan.photoUrl }))
                      }
                    }}
                    className="h-96 w-full object-cover object-top transition-transform duration-300 hover:scale-105"
                  />
                  {showAiBadge && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute bottom-2 right-2 bg-aubergine/80 px-2 py-0.5 text-[10px] font-medium tracking-wide text-creme-50 backdrop-blur-[2px]"
                    >
                      Ilustrativa · IA
                    </span>
                  )}
                </div>
                <div className="flex flex-col items-center gap-1 pt-4 text-center">
                  <span className="text-[11px] uppercase tracking-widest text-ink-soft/70">
                    {artisan.technique} · {artisan.hub}
                  </span>
                  <h3 className="text-sm font-medium uppercase tracking-wide text-ink">{artisan.name}</h3>
                  <p className="text-xs text-ink-soft">{artisan.bio}</p>
                </div>
              </Link>
            )
          })}
        </div>

        {status === 'ready' && orderedArtisans.length > 0 && (
          <div className="flex flex-col items-center gap-4 pt-2">
            <span className="text-xs text-ink-soft">
              Mostrando {visibleArtisans.length} de {orderedArtisans.length}{' '}
              {orderedArtisans.length === 1 ? 'artesão' : 'artesãos'}
            </span>

            {!hasQuery && orderedArtisans.length > INITIAL_VISIBLE && (
              <button
                type="button"
                onClick={() => setShowAll((prev) => !prev)}
                className="cursor-pointer bg-aubergine px-8 py-3 text-sm font-semibold text-creme-50 transition-colors hover:bg-aubergine-400"
              >
                {showAll ? 'Mostrar menos artesãos' : 'Ver mais artesãos'}
              </button>
            )}
          </div>
        )}
      </Container>
    </section>
  )
}
