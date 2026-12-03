import { apiRequest } from './api'
import type { CatalogItem } from './catalogTypes'
import { PIECE_MAX_PHOTO_BYTES, PIECE_PHOTO_TYPES, readFileAsBase64, type PiecePhotoType } from './pieceService'

export interface Artisan {
  id: string
  name: string
  hub: string
  technique: string
  bio: string
  since?: number | null
  photoUrl: string
  photoAlt: string
  coverUrl: string
  coverAlt: string
  email?: string | null
  pieces?: CatalogItem[]
}

interface ArtisanListResponse {
  dados: Artisan[]
}

/** Perfis públicos de artesãos consumidos pela Fake API. */
export const artisanService = {
  async list(): Promise<Artisan[]> {
    const response = await apiRequest<ArtisanListResponse>('/artesaos?limit=100', undefined, 'Não foi possível carregar os artesãos.')
    return response.dados
  },

  async get(id: string): Promise<Artisan> {
    return apiRequest<Artisan>(`/artesaos/${encodeURIComponent(id)}`, undefined, 'Artesão não encontrado.')
  },

  async create(data: Omit<Artisan, 'id'> & { email?: string }): Promise<Artisan> {
    return apiRequest<Artisan>('/artesaos', { method: 'POST', body: JSON.stringify(data) }, 'Não foi possível cadastrar o artesão.')
  },
}

/** Foto de perfil (`foto`) ou capa (`capa`) da página pública do artesão (HU-08). */
export type ArtisanImageKind = 'foto' | 'capa'

export interface ArtisanImage {
  url: string
  alt: string
}

export interface MyArtisanImages {
  artesaoId: string
  /** Caminho da página pública, ex.: `/artesaos/<id>`. */
  paginaPublica: string
  foto: ArtisanImage | null
  capa: ArtisanImage | null
}

/** Mesmas regras do backend (backend/src/validators/artesaoImagens.validator.ts). */
export const ARTISAN_IMAGE_TYPES = PIECE_PHOTO_TYPES
export const ARTISAN_IMAGE_MAX_BYTES = PIECE_MAX_PHOTO_BYTES
export const ARTISAN_IMAGE_ALT_MAX = 200

/** Mensagem de erro para um arquivo inválido, ou `null` se ele pode ser enviado. */
export function validateArtisanImageFile(file: File): string | null {
  if (!(ARTISAN_IMAGE_TYPES as readonly string[]).includes(file.type)) {
    return 'Formato não suportado. Use uma imagem JPEG ou PNG.'
  }
  if (file.size > ARTISAN_IMAGE_MAX_BYTES) {
    return `A imagem excede o tamanho máximo de ${ARTISAN_IMAGE_MAX_BYTES / (1024 * 1024)} MB.`
  }
  return null
}

interface MyArtisanImagesResponse {
  dados: MyArtisanImages
}

/** Imagens do perfil público do artesão autenticado. */
export const artisanProfileImageService = {
  async get(): Promise<MyArtisanImages> {
    const response = await apiRequest<MyArtisanImagesResponse>(
      '/artesaos/me/imagens',
      undefined,
      'Não foi possível carregar as imagens do seu perfil.',
    )
    return response.dados
  },

  async upload(kind: ArtisanImageKind, file: File, altText: string): Promise<MyArtisanImages> {
    const conteudoBase64 = await readFileAsBase64(file)
    const response = await apiRequest<MyArtisanImagesResponse>(
      `/artesaos/me/imagens/${kind}`,
      {
        method: 'PUT',
        body: JSON.stringify({
          tipoMime: file.type as PiecePhotoType,
          conteudoBase64,
          textoAlternativo: altText.trim() || null,
        }),
      },
      'Não foi possível enviar a imagem.',
    )
    return response.dados
  },

  async remove(kind: ArtisanImageKind): Promise<MyArtisanImages> {
    const response = await apiRequest<MyArtisanImagesResponse>(
      `/artesaos/me/imagens/${kind}`,
      { method: 'DELETE' },
      'Não foi possível remover a imagem.',
    )
    return response.dados
  },
}
