/**
 * Contratos da gestão das imagens do perfil público do artesão (HU-08 / T-MES-03):
 * foto de perfil (`artesaos.foto_url`) e capa (`artesaos.cover_url`).
 */

export type TipoImagemArtesao = 'foto' | 'capa';

export const TIPOS_IMAGEM_ARTESAO: readonly TipoImagemArtesao[] = ['foto', 'capa'];

export interface ImagensArtesaoRecord {
  readonly artesaoId: string;
  readonly nome: string;
  readonly atelieNome: string | null;
  readonly fotoUrl: string | null;
  readonly fotoAlt: string | null;
  readonly coverUrl: string | null;
  readonly coverAlt: string | null;
}

export interface SubstituirImagemArtesaoInput {
  readonly artesaoId: string;
  readonly tipo: TipoImagemArtesao;
  /** URL lida antes da troca; a gravação só ocorre se ela ainda for a atual (evita corrida). */
  readonly urlAnterior: string | null;
  /** `null` remove a imagem. */
  readonly url: string | null;
  readonly alt: string | null;
}

export interface ArtesaoImagensRepository {
  /** Artesão do usuário autenticado; `null` se o usuário não for artesão habilitado e ativo. */
  buscarPorUsuarioId(usuarioId: string): Promise<ImagensArtesaoRecord | null>;
  /** Devolve `false` quando outra requisição trocou a imagem no meio do caminho. */
  substituirImagem(input: SubstituirImagemArtesaoInput): Promise<boolean>;
}
