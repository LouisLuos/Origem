import { artesaoRepository } from '../repositories/artesao.repository.js';
import type {
  ArtesaoLookupRepository,
  ArtesaoOpenGraphMetadata,
  ArtesaoPublico,
  ArtesaoSeoMetadata,
  PortfolioArtesaoPublico,
} from '../repositories/artesao.repository.js';
import { paginate } from '../utils/pagination.util.js';
import type { PaginatedResult } from '../utils/pagination.util.js';

export interface ListarArtesaosQuery {
  page?: number;
  limit?: number;
  q?: string;
  hub?: string;
  technique?: string;
}

export type ListarArtesaosResultado = PaginatedResult<ArtesaoPublico>;

function resumirBiografiaCultural(artesao: ArtesaoPublico): string {
  const bioLimpa = artesao.bio.replace(/\s+/g, ' ').trim();
  if (bioLimpa.length > 0) {
    return bioLimpa.length <= 160 ? bioLimpa : `${bioLimpa.slice(0, 157).trimEnd()}...`;
  }

  const detalhes = [artesao.technique.trim(), artesao.hub.trim()].filter((v) => v.length > 0);
  if (detalhes.length > 0) {
    return `Conheça a trajetória e o acervo autoral de ${artesao.name} (${detalhes.join(' · ')}) no marketplace Origem.`;
  }

  return `Conheça a trajetória e o acervo autoral de ${artesao.name} no marketplace Origem.`;
}

export function montarMetadadosPortfolioArtesao(
  artesao: ArtesaoPublico,
  appPublicUrl: string = process.env.APP_PUBLIC_URL?.trim() || 'http://localhost:5173',
): { readonly seo: ArtesaoSeoMetadata; readonly openGraph: ArtesaoOpenGraphMetadata } {
  const baseUrl = appPublicUrl.replace(/\/+$/, '');
  const canonicalPath = `/artesaos/${encodeURIComponent(artesao.id)}`;
  const titleParts = [artesao.name.trim()];
  if (artesao.hub.trim()) {
    titleParts.push(artesao.hub.trim());
  }
  const title = `${titleParts.join(' · ')} | Origem`;
  const description = resumirBiografiaCultural(artesao);
  const image = artesao.coverUrl.trim() || artesao.photoUrl.trim() || artesao.pieces[0]?.imageUrl?.trim() || null;
  const imageAlt = artesao.coverAlt.trim() || artesao.photoAlt.trim() || artesao.name.trim();
  const keywords = Array.from(
    new Set(
      [
        artesao.name.trim(),
        artesao.hub.trim(),
        artesao.technique.trim(),
        'artesanato pernambucano',
        'mestre artesão',
        'economia criativa',
      ].filter((item) => item.length > 0),
    ),
  );

  return {
    seo: {
      title,
      description,
      canonicalPath,
      keywords,
    },
    openGraph: {
      title,
      description,
      type: 'profile',
      url: `${baseUrl}${canonicalPath}`,
      image,
      imageAlt,
      locale: 'pt_BR',
      siteName: 'Origem',
    },
  };
}

export class ArtesaoService {
  constructor(private readonly repository: ArtesaoLookupRepository = artesaoRepository) {}

  async listar(options: ListarArtesaosQuery = {}): Promise<ListarArtesaosResultado> {
    let artesaos = await this.repository.findAll();

    // Filtro por busca textual (nome, polo ou técnica)
    if (options.q) {
      const termo = options.q.trim().toLowerCase();
      artesaos = artesaos.filter(
        (a) =>
          a.name.toLowerCase().includes(termo) ||
          a.hub.toLowerCase().includes(termo) ||
          a.technique.toLowerCase().includes(termo),
      );
    }

    if (options.hub) {
      const hubLower = options.hub.trim().toLowerCase();
      artesaos = artesaos.filter((a) => a.hub.toLowerCase() === hubLower);
    }

    if (options.technique) {
      const techLower = options.technique.trim().toLowerCase();
      artesaos = artesaos.filter((a) => a.technique.toLowerCase() === techLower);
    }

    return paginate(artesaos, {
      page: options.page,
      limit: options.limit,
      defaultLimit: 20,
    });
  }

  async buscarPorId(id: string): Promise<ArtesaoPublico | null> {
    return this.repository.findById(id);
  }

  /**
   * Retorna o portfólio público do mestre artesão com isolamento estrito de catálogo
   * e metadados de SEO cultural / Open Graph populados (HU-08 / TC07).
   */
  async buscarPortfolioPorId(
    id: string,
    appPublicUrl?: string,
  ): Promise<PortfolioArtesaoPublico | null> {
    const artesao = await this.repository.findPortfolioById(id);
    if (!artesao) return null;

    // Garantia adicional na camada de serviço: nenhuma peça de outro artesão vaza no payload.
    const pieces = artesao.pieces.filter((piece) => piece.artisanId === artesao.id);
    const sanitizado: ArtesaoPublico = {
      ...artesao,
      email: null,
      pieces,
    };
    const { seo, openGraph } = montarMetadadosPortfolioArtesao(sanitizado, appPublicUrl);

    return {
      ...sanitizado,
      totalPecas: pieces.length,
      seo,
      openGraph,
    };
  }
}

export const artesaoService = new ArtesaoService();
