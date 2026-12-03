import { performance } from 'node:perf_hooks';
import {
  prismaCatalogoFtsRepository,
  type CatalogoFtsRepository,
  type ItemCatalogoFts,
  type MecanismoBuscaCatalogo,
} from '../repositories/catalogoFts.repository.js';

export interface ListarCatalogoQuery {
  readonly page?: number;
  readonly limit?: number;
  readonly q?: string;
  /** Seleção múltipla: peças de qualquer um dos polos informados (OR). */
  readonly polos?: readonly string[];
  /** Seleção múltipla: peças de qualquer uma das tipologias informadas (OR). */
  readonly tipologias?: readonly string[];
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
      readonly polos: readonly string[];
      readonly tipologias: readonly string[];
    };
  };
}

const DEFAULT_LIMIT = 20;

function normalizarLista(valores: readonly string[] | undefined): string[] {
  return (valores ?? []).map((v) => v.trim()).filter((v) => v.length > 0);
}
const MAX_LIMIT = 100;

export class CatalogoService {
  constructor(private readonly repository: CatalogoFtsRepository = prismaCatalogoFtsRepository) {}

  async listar(query: ListarCatalogoQuery = {}): Promise<ListarCatalogoResultado> {
    const inicio = performance.now();
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(MAX_LIMIT, Math.max(1, query.limit ?? DEFAULT_LIMIT));
    const q = query.q?.trim() || undefined;
    const polos = normalizarLista(query.polos);
    const tipologias = normalizarLista(query.tipologias);

    const { itens, totalItens, mecanismoBusca } = await this.repository.buscar({
      q,
      polos,
      tipologias,
      page,
      limit,
    });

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
          polos,
          tipologias,
        },
      },
    };
  }
}

export const catalogoService = new CatalogoService();
