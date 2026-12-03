import { apiRequest } from './api'
import type { CatalogItem } from './catalogTypes'
import type { RecommendationOrigin } from '@/utils/recommendation.util'

export interface RecommendedProduct extends CatalogItem {
  readonly score: number
  readonly similaridade?: number
  readonly coocorrencia?: number
  readonly motivos: readonly string[]
}

export interface ProductRecommendationsResponse {
  readonly produtoId: string
  readonly origem: RecommendationOrigin
  readonly fallback: boolean
  readonly modelo: string | null
  readonly motivoFallback: string | null
  readonly total: number
  readonly dados: readonly RecommendedProduct[]
}

/**
 * Consome `GET /api/v1/produtos/:id/recomendacoes` (HU-24), integrado ao serviço
 * `ia-recomendador` com fallback acadêmico automático quando o recomendador estiver indisponível.
 */
export const recommendationService = {
  async listByProduct(productId: string, limite = 4): Promise<ProductRecommendationsResponse> {
    const params = new URLSearchParams({ limite: String(limite) })
    return apiRequest<ProductRecommendationsResponse>(
      `/produtos/${encodeURIComponent(productId)}/recomendacoes?${params.toString()}`,
      undefined,
      'Não foi possível carregar recomendações para esta peça.',
    )
  },
}
