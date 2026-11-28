export const PRODUCT_FALLBACK_IMAGE = '/media/peca.webp'

/**
 * Indica se a imagem exibida é uma ilustração gerada por IA armazenada no acervo local
 * (ou marcada explicitamente no texto alternativo), não uma fotografia autêntica da peça.
 */
export function isAiIllustration(imageUrl: string, imageAlt?: string): boolean {
  if (imageUrl.startsWith('/media/produtos/')) return true
  return (imageAlt ?? '').toLowerCase().includes('gerada por ia')
}

export function isGenericPlaceholder(imageUrl: string): boolean {
  return imageUrl === PRODUCT_FALLBACK_IMAGE
}

export function applyProductImageFallback(img: HTMLImageElement): void {
  if (img.dataset.fallbackApplied === 'true') return
  img.dataset.fallbackApplied = 'true'
  img.src = PRODUCT_FALLBACK_IMAGE
}
