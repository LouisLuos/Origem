import { catalogRequest } from './catalogRequest'
import type { CatalogItem } from './catalogTypes'

interface ProductListResponse {
  dados: CatalogItem[]
}

/** Filtros da vitrine resolvidos no banco pela busca FTS (HU-07). */
export interface CatalogSearchParams {
  /** Termos livres; a API ordena o resultado por relevância textual (`ts_rank`). */
  q?: string
  /** Seleção múltipla de polos (OR). */
  polos?: readonly string[]
  /** Seleção múltipla de tipologias (OR). */
  tipologias?: readonly string[]
}

/** Mesmo teto usado pela listagem completa da vitrine. */
const SEARCH_LIMIT = 100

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

  /** Busca textual e filtros combinados via `GET /catalogo` (PostgreSQL FTS + índice GIN). */
  async search({ q, polos = [], tipologias = [] }: CatalogSearchParams): Promise<CatalogItem[]> {
    const params = new URLSearchParams({ limit: String(SEARCH_LIMIT) })
    const termo = q?.trim()
    if (termo) params.set('q', termo)
    for (const polo of polos) params.append('polo', polo)
    for (const tipologia of tipologias) params.append('tipologia', tipologia)

    const response = await catalogRequest<ProductListResponse>(`/catalogo?${params.toString()}`)
    return response.dados
  },
}
