'use client'

import { useEffect, useId, useState } from 'react'
import type { ChangeEvent } from 'react'
import { ExternalLink, ImageIcon, Trash2, Upload } from 'lucide-react'
import { Button, ButtonLink, Input, cn } from '@/design-system'
import { ErrorBlock, LoadingBlock } from '@/components/AsyncState'
import { isApiError } from '@/services/api'
import {
  ARTISAN_IMAGE_ALT_MAX,
  ARTISAN_IMAGE_TYPES,
  artisanProfileImageService,
  validateArtisanImageFile,
  type ArtisanImageKind,
  type MyArtisanImages,
} from '@/services/artisanService'

const IMAGE_COPY: Record<
  ArtisanImageKind,
  { title: string; hint: string; altPlaceholder: string; previewClass: string }
> = {
  foto: {
    title: 'Foto de perfil',
    hint: 'Seu retrato, exibido em destaque na página pública. Prefira uma imagem quadrada.',
    altPlaceholder: 'Ex.: Mestra Ana modelando uma peça de barro',
    previewClass: 'aspect-square w-40',
  },
  capa: {
    title: 'Imagem de capa',
    hint: 'Faixa larga no topo da página pública (proporção 21:9), como o ateliê ou o polo.',
    altPlaceholder: 'Ex.: Fachada do ateliê em Tracunhaém',
    previewClass: 'aspect-21/9 w-full',
  },
}

function errorMessage(reason: unknown, fallback: string) {
  return isApiError(reason) || reason instanceof Error ? reason.message : fallback
}

/**
 * Foto de perfil e capa da página pública do artesão (HU-08 / T-MES-03).
 * Exibida só para o titular: a imagem é da pessoa, não do ateliê, e o backend
 * só aceita alterações do próprio artesão autenticado.
 */
export function ArtisanPublicProfileSection() {
  const [images, setImages] = useState<MyArtisanImages | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    let active = true
    setStatus('loading')
    setLoadError(null)
    artisanProfileImageService
      .get()
      .then((result) => {
        if (!active) return
        setImages(result)
        setStatus('ready')
      })
      .catch((reason: unknown) => {
        if (!active) return
        setLoadError(errorMessage(reason, 'Não foi possível carregar as imagens do seu perfil.'))
        setStatus('error')
      })
    return () => {
      active = false
    }
  }, [reloadTick])

  return (
    <section
      aria-labelledby="artisan-public-profile-title"
      className="flex flex-col gap-6 border border-border bg-surface p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-ink-soft">
            Página pública do artesão
          </p>
          <h2 id="artisan-public-profile-title" className="pt-1 text-xl font-semibold text-ink">
            Foto de perfil e capa
          </h2>
          <p className="pt-1 text-sm text-ink-soft">
            JPEG ou PNG de até 5 MB. As imagens são otimizadas automaticamente e substituem as
            anteriores.
          </p>
        </div>
        {images && (
          <ButtonLink href={images.paginaPublica} variant="outline" size="sm">
            <ExternalLink className="mr-2 h-4 w-4" aria-hidden="true" />
            Ver página pública
          </ButtonLink>
        )}
      </div>

      {status === 'loading' && <LoadingBlock label="Carregando imagens do perfil…" />}
      {status === 'error' && (
        <ErrorBlock message={loadError} onRetry={() => setReloadTick((tick) => tick + 1)} />
      )}

      {status === 'ready' && images && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          {(['foto', 'capa'] as const).map((kind) => (
            <ArtisanImageEditor key={kind} kind={kind} images={images} onChange={setImages} />
          ))}
        </div>
      )}
    </section>
  )
}

interface ArtisanImageEditorProps {
  readonly kind: ArtisanImageKind
  readonly images: MyArtisanImages
  readonly onChange: (next: MyArtisanImages) => void
}

function ArtisanImageEditor({ kind, images, onChange }: ArtisanImageEditorProps) {
  const fileInputId = useId()
  const copy = IMAGE_COPY[kind]
  const current = images[kind]

  const [file, setFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [altText, setAltText] = useState('')
  const [busy, setBusy] = useState<'upload' | 'remove' | null>(null)
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; message: string } | null>(null)

  // URLs `blob:` da prévia local são liberadas ao trocar de arquivo ou desmontar.
  useEffect(() => {
    if (!file) {
      setPreviewUrl(null)
      return
    }
    const url = URL.createObjectURL(file)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0] ?? null
    event.target.value = ''
    setFeedback(null)
    if (!selected) return
    const invalid = validateArtisanImageFile(selected)
    if (invalid) {
      setFile(null)
      setFeedback({ kind: 'error', message: invalid })
      return
    }
    setFile(selected)
  }

  const handleUpload = async () => {
    if (!file) return
    setBusy('upload')
    setFeedback(null)
    try {
      onChange(await artisanProfileImageService.upload(kind, file, altText))
      setFile(null)
      setAltText('')
      setFeedback({ kind: 'success', message: `${copy.title} atualizada na página pública.` })
    } catch (reason) {
      setFeedback({ kind: 'error', message: errorMessage(reason, 'Não foi possível enviar a imagem.') })
    } finally {
      setBusy(null)
    }
  }

  const handleRemove = async () => {
    setBusy('remove')
    setFeedback(null)
    try {
      onChange(await artisanProfileImageService.remove(kind))
      setFeedback({ kind: 'success', message: `${copy.title} removida.` })
    } catch (reason) {
      setFeedback({ kind: 'error', message: errorMessage(reason, 'Não foi possível remover a imagem.') })
    } finally {
      setBusy(null)
    }
  }

  const shownUrl = previewUrl ?? current?.url ?? null

  return (
    <div className="flex flex-col gap-4 border border-border bg-surface-muted/40 p-4">
      <div>
        <h3 className="text-sm font-semibold uppercase tracking-widest text-ink">{copy.title}</h3>
        <p className="pt-1 text-xs text-ink-soft">{copy.hint}</p>
      </div>

      <div className={cn('overflow-hidden border border-border bg-surface-muted', copy.previewClass)}>
        {shownUrl ? (
          <img
            src={shownUrl}
            alt={previewUrl ? `Prévia: ${copy.title.toLowerCase()}` : (current?.alt ?? '')}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-ink-soft">
            <ImageIcon className="h-8 w-8" aria-hidden="true" />
            <span className="sr-only">Nenhuma imagem cadastrada</span>
          </div>
        )}
      </div>
      {previewUrl && <p className="text-xs text-ink-soft">Prévia — ainda não enviada.</p>}

      <div className="flex flex-col gap-3">
        <label
          htmlFor={fileInputId}
          className="inline-flex w-fit cursor-pointer items-center gap-2 border border-border px-4 py-2 text-sm font-medium text-ink transition-colors hover:border-terracota-400 hover:text-terracota-600"
        >
          <Upload className="h-4 w-4" aria-hidden="true" />
          {current || file ? 'Escolher outra imagem' : 'Escolher imagem'}
          <input
            id={fileInputId}
            type="file"
            accept={ARTISAN_IMAGE_TYPES.join(',')}
            onChange={handleFile}
            className="sr-only"
            disabled={busy !== null}
          />
        </label>

        {file && (
          <Input
            label="Descrição da imagem (opcional)"
            value={altText}
            maxLength={ARTISAN_IMAGE_ALT_MAX}
            placeholder={copy.altPlaceholder}
            onChange={(event) => setAltText(event.target.value)}
          />
        )}

        <div className="flex flex-wrap gap-2">
          {file && (
            <>
              <Button type="button" size="sm" onClick={() => void handleUpload()} disabled={busy !== null}>
                {busy === 'upload' ? 'Enviando…' : 'Salvar imagem'}
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setFile(null)} disabled={busy !== null}>
                Cancelar
              </Button>
            </>
          )}
          {!file && current && (
            <Button type="button" variant="ghost" size="sm" onClick={() => void handleRemove()} disabled={busy !== null}>
              <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
              {busy === 'remove' ? 'Removendo…' : 'Remover'}
            </Button>
          )}
        </div>
      </div>

      {feedback && (
        <p
          role={feedback.kind === 'error' ? 'alert' : 'status'}
          className={feedback.kind === 'error' ? 'text-xs text-danger' : 'text-xs text-oliva-600'}
        >
          {feedback.message}
        </p>
      )}
    </div>
  )
}
