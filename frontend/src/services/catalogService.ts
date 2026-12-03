import { catalogRequest } from './catalogRequest'
import type { CatalogItem } from './catalogTypes'
import type { RecommendationSource } from '@/utils/recommendation.util'

interface ProductListResponse {
  dados: CatalogItem[]
}

export interface RecommendedCatalogItem extends CatalogItem {
  readonly rank: number
  readonly score: number
  readonly similaridade: number
  readonly coocorrencia: number
  readonly motivos: readonly string[]
}

export interface ProductRecommendationsResponse {
  readonly produtoBaseId: string
  readonly origem: RecommendationSource
  readonly fallbackUtilizado: boolean
  readonly modelo: string
  readonly aviso: string | null
  readonly dados: readonly RecommendedCatalogItem[]
}

/**
 * Consultas públicas do catálogo usadas pela vitrine e pela página de produto.
 */
export const catalogService = {
  async list(): Promise<CatalogItem[]> {
    const response = await catalogRequest<ProductListResponse>('/produtos?limit=100')
    return response.dados
  },

  async get(id: string): Promise<CatalogItem> {
    return catalogRequest<CatalogItem>(`/produtos/${encodeURIComponent(id)}`)
  },

  async getRecommendations(id: string, limite = 4): Promise<ProductRecommendationsResponse> {
    return catalogRequest<ProductRecommendationsResponse>(
      `/produtos/${encodeURIComponent(id)}/recomendacoes?limite=${encodeURIComponent(String(limite))}`,
    )
  },
}
