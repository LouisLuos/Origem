export const PRODUCT_FALLBACK_IMAGE = '/media/peca.webp'
export const ARTISAN_FALLBACK_IMAGE = '/media/artesao.webp'
export const ARTISAN_COVER_FALLBACK_IMAGE = '/media/capa.webp'

/**
 * Indica se a imagem exibida é uma ilustração gerada por IA armazenada no acervo local
 * (ou marcada explicitamente no texto alternativo), não uma fotografia autêntica da peça.
 */
export function isAiIllustration(imageUrl: string, imageAlt?: string): boolean {
  if (imageUrl.startsWith('/media/produtos/')) return true
  return (imageAlt ?? '').toLowerCase().includes('gerada por ia')
}

export function isAiArtisanIllustration(photoUrl: string, photoAlt?: string): boolean {
  if (photoUrl.startsWith('/media/artesaos/')) return true
  return (photoAlt ?? '').toLowerCase().includes('gerada por ia')
}

export function isGenericPlaceholder(imageUrl: string): boolean {
  return imageUrl === PRODUCT_FALLBACK_IMAGE
}

function applyImageFallback(img: HTMLImageElement, fallbackSrc: string): void {
  if (img.dataset.fallbackApplied === 'true') return
  img.dataset.fallbackApplied = 'true'
  img.src = fallbackSrc
}

export function applyProductImageFallback(img: HTMLImageElement): void {
  applyImageFallback(img, PRODUCT_FALLBACK_IMAGE)
}

export function applyArtisanImageFallback(img: HTMLImageElement): void {
  applyImageFallback(img, ARTISAN_FALLBACK_IMAGE)
}

export function applyArtisanCoverFallback(img: HTMLImageElement): void {
  applyImageFallback(img, ARTISAN_COVER_FALLBACK_IMAGE)
}
