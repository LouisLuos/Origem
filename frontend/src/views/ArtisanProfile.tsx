'use client'

import { useState } from 'react'
import { ChevronRight, MapPin, Package, Sparkles } from 'lucide-react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { Button, ButtonLink, Container, ProductCard } from '@/design-system'
import { ErrorBlock, ResourceGate } from '@/components/AsyncState'
import { useArtisans } from '@/context/ArtisanContext'
import { useCatalog } from '@/context/CatalogContext'
import { useProductFilter } from '@/context/ProductFilterContext'
import { findArtisanOf } from '@/utils/artisanMatch'
import {
  ARTISAN_COVER_FALLBACK_IMAGE,
  ARTISAN_FALLBACK_IMAGE,
  isAiArtisanIllustration,
} from '@/utils/productMedia'
import type { Artisan } from '@/services/artisanService'

interface ArtisanProfileProps {
  initialArtisan?: Artisan
}

export function ArtisanProfile({ initialArtisan }: ArtisanProfileProps) {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const { selectTechnique } = useProductFilter()

  const { artisans, status: artisansStatus, error: artisansError, reload: reloadArtisans } = useArtisans()
  const { products: catalogProducts, status: catalogStatus, error: catalogError, reload: reloadCatalog } = useCatalog()
  const [failedPhotoSrc, setFailedPhotoSrc] = useState<string | null>(null)
  const [failedCoverSrc, setFailedCoverSrc] = useState<string | null>(null)

  const artisan = initialArtisan ?? artisans.find((item) => item.id === id)

  if (!initialArtisan && (artisansStatus === 'loading' || (artisan && catalogStatus === 'loading'))) {
    return <ResourceGate status="loading" label="Carregando perfil…" spacing="detail" />
  }

  if (artisansStatus === 'error') {
    return <ResourceGate status="error" error={artisansError} onRetry={reloadArtisans} spacing="detail" />
  }

  if (!artisan) {
    return (
      <main id="main-content" className="pb-24 pt-32">
        <Container className="flex flex-col items-center gap-4 text-center">
          <h1 className="text-2xl font-semibold text-ink">Artesão não encontrado</h1>
          <p className="max-w-md text-ink-soft">
            O perfil que você procura não existe ou não está mais disponível.
          </p>
          <ButtonLink href="/#artesaos" variant="primary">
            Voltar aos artesãos
          </ButtonLink>
        </Container>
      </main>
    )
  }

  const products = initialArtisan?.pieces
    ? initialArtisan.pieces
    : catalogProducts.filter((product) => findArtisanOf(product, artisans)?.id === artisan.id)

  const goToTechnique = () => {
    selectTechnique(artisan.technique)
    router.push('/#vitrine')
  }

  const hasSince = typeof artisan.since === 'number' && artisan.since > 0
  const currentPhotoSrc = failedPhotoSrc === artisan.photoUrl ? ARTISAN_FALLBACK_IMAGE : artisan.photoUrl
  const currentCoverSrc = failedCoverSrc === artisan.coverUrl ? ARTISAN_COVER_FALLBACK_IMAGE : artisan.coverUrl
  const showAiArtisanNotice =
    isAiArtisanIllustration(currentPhotoSrc, artisan.photoAlt) && currentPhotoSrc !== ARTISAN_FALLBACK_IMAGE

  return (
    <main id="main-content" className="pb-16 sm:pb-24">
      <Container className="pt-24 sm:pt-28">
        <nav aria-label="Trilha de navegação" className="flex flex-wrap items-center gap-1.5 pb-4 text-xs text-ink-soft">
          <Link href="/#artesaos" className="hover:text-terracota-600 hover:underline underline-offset-4">
            Artesãos
          </Link>
          <ChevronRight className="h-3 w-3" aria-hidden="true" />
          <span aria-current="page" className="truncate text-ink">
            {artisan.name}
          </span>
        </nav>
      </Container>

      <div className="relative">
        <div className="aspect-21/9 w-full overflow-hidden bg-surface-muted">
          <img
            src={currentCoverSrc}
            alt={artisan.coverAlt}
            onError={() => {
              if (currentCoverSrc !== ARTISAN_COVER_FALLBACK_IMAGE) {
                setFailedCoverSrc(artisan.coverUrl)
              }
            }}
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-aubergine/30" aria-hidden="true" />
        </div>

        <Container className="absolute inset-x-0 bottom-0 translate-y-1/2">
          <div className="relative h-32 w-32 border-4 border-creme bg-surface-muted sm:h-40 sm:w-40">
            <img
              src={currentPhotoSrc}
              alt={artisan.photoAlt}
              onError={() => {
                if (currentPhotoSrc !== ARTISAN_FALLBACK_IMAGE) {
                  setFailedPhotoSrc(artisan.photoUrl)
                }
              }}
              className="h-full w-full object-cover"
            />
            {showAiArtisanNotice && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute bottom-1.5 right-1.5 bg-aubergine/80 px-2 py-0.5 text-[10px] font-medium tracking-wide text-creme-50 backdrop-blur-[2px]"
              >
                Ilustrativa · IA
              </span>
            )}
          </div>
        </Container>
      </div>

      <Container className="pt-20 sm:pt-24">
        <div className="flex flex-col gap-6 border-b border-border pb-10 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex flex-col gap-1">
            <button
              type="button"
              onClick={goToTechnique}
              className="w-fit cursor-pointer text-xs font-semibold uppercase tracking-widest text-terracota-600 hover:underline underline-offset-4"
            >
              {artisan.technique}
            </button>
            <h1 className="text-2xl font-semibold text-ink sm:text-3xl">{artisan.name}</h1>
            <span className="flex items-center gap-1.5 text-sm text-ink-soft">
              <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
              {artisan.hub}
            </span>
            {showAiArtisanNotice && (
              <p className="pt-1 text-xs text-ink-soft">
                Imagem ilustrativa do ofício gerada por IA — não é retrato fotográfico autêntico do artesão.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-6 border-t border-border pt-4 sm:w-auto sm:border-0 sm:pt-0 sm:text-right sm:gap-8">
            {hasSince && (
              <div className="flex flex-col">
                <span className="text-lg font-semibold text-ink">{new Date().getFullYear() - (artisan.since as number)}</span>
                <span className="text-xs text-ink-soft">anos de ofício</span>
              </div>
            )}
            <div className="flex flex-col">
              <span className="text-lg font-semibold text-ink">{products.length}</span>
              <span className="text-xs text-ink-soft">{products.length === 1 ? 'peça na loja' : 'peças na loja'}</span>
            </div>
            {hasSince && (
              <div className="flex flex-col">
                <span className="text-lg font-semibold text-ink">{artisan.since}</span>
                <span className="text-xs text-ink-soft">início do ofício</span>
              </div>
            )}
          </div>
        </div>

        <div className="grid gap-10 pt-10 lg:grid-cols-[2fr_1fr] lg:gap-14">
          <div className="flex min-w-0 flex-col gap-3">
            <h2 className="text-sm font-semibold uppercase tracking-widest text-ink">Sobre {artisan.name}</h2>
            <p className="text-sm leading-relaxed text-ink-soft">{artisan.bio}</p>
          </div>

          <div className="flex flex-col gap-3 border-t border-border pt-6 lg:border-t-0 lg:border-l lg:pl-10 lg:pt-0">
            <div className="flex items-start gap-2.5">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-terracota-500" aria-hidden="true" />
              <div className="flex flex-col">
                <span className="text-xs font-semibold text-ink">Técnica principal</span>
                <span className="text-xs text-ink-soft">{artisan.technique}</span>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-terracota-500" aria-hidden="true" />
              <div className="flex flex-col">
                <span className="text-xs font-semibold text-ink">Polo cultural</span>
                <span className="text-xs text-ink-soft">{artisan.hub}</span>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Package className="mt-0.5 h-4 w-4 shrink-0 text-terracota-500" aria-hidden="true" />
              <div className="flex flex-col">
                <span className="text-xs font-semibold text-ink">Peças disponíveis</span>
                <span className="text-xs text-ink-soft">{products.length}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-16 flex flex-col gap-8 border-t border-border pt-16 sm:mt-20 sm:pt-20">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="text-xl font-semibold text-ink sm:text-2xl">Peças de {artisan.name}</h2>
            {products.length > 0 && (
              <Button variant="outline" size="sm" onClick={goToTechnique}>
                Ver mais de {artisan.technique}
              </Button>
            )}
          </div>

          {!initialArtisan && catalogStatus === 'error' ? (
            <ErrorBlock message={catalogError} onRetry={reloadCatalog} />
          ) : products.length > 0 ? (
            <div className="grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-4">
              {products.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          ) : (
            <p className="text-sm text-ink-soft">Nenhuma peça disponível deste artesão no momento.</p>
          )}
        </div>
      </Container>
    </main>
  )
}
