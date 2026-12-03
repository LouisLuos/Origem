import { performance } from 'node:perf_hooks';
import {
  prismaCatalogoFtsRepository,
  type CatalogoFtsRepository,
  type ItemCatalogoFts,
  type MecanismoBuscaCatalogo,
} from '../repositories/catalogoFts.repository.js';
import { AppError } from '../utils/AppError.js';

export interface ListarCatalogoQuery {
  readonly page?: number;
  readonly limit?: number;
  readonly q?: string;
  readonly polo?: string;
  readonly tipologia?: string;
}

export interface ListarCatalogoResultado {
  readonly dados: readonly ItemCatalogoFts[];
  readonly meta: {
    readonly paginaAtual: number;
    readonly itensPorPagina: number;
    readonly totalItens: number;
    readonly totalPaginas: number;
    readonly temProxima: boolean;
    readonly temAnterior: boolean;
    readonly mecanismoBusca: MecanismoBuscaCatalogo;
    readonly tempoExecucaoMs: number;
    readonly filtros: {
      readonly q: string | null;
      readonly polo: string | null;
      readonly tipologia: string | null;
    };
  };
}

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

export class CatalogoService {
  constructor(private readonly repository: CatalogoFtsRepository = prismaCatalogoFtsRepository) {}

  async listar(query: ListarCatalogoQuery = {}): Promise<ListarCatalogoResultado> {
    const inicio = performance.now();
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(MAX_LIMIT, Math.max(1, query.limit ?? DEFAULT_LIMIT));
    const q = query.q?.trim() || undefined;
    const polo = query.polo?.trim() || undefined;
    const tipologia = query.tipologia?.trim() || undefined;

    let resultadoBusca;
    try {
      resultadoBusca = await this.repository.buscar({
        q,
        polo,
        tipologia,
        page,
        limit,
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(
        'Busca textual temporariamente indisponível.',
        503,
        'BUSCA_FTS_INDISPONIVEL',
      );
    }

    const { itens, totalItens, mecanismoBusca } = resultadoBusca;
    const totalPaginas = Math.max(1, Math.ceil(totalItens / limit));
    const tempoExecucaoMs = Number((performance.now() - inicio).toFixed(2));

    return {
      dados: itens,
      meta: {
        paginaAtual: page,
        itensPorPagina: limit,
        totalItens,
        totalPaginas,
        temProxima: page < totalPaginas,
        temAnterior: page > 1,
        mecanismoBusca: mecanismoBusca ?? 'postgresql_fts_gin_ts_rank',
        tempoExecucaoMs,
        filtros: {
          q: q ?? null,
          polo: polo ?? null,
          tipologia: tipologia ?? null,
        },
      },
    };
  }
}

export const catalogoService = new CatalogoService();
