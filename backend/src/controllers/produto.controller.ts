import type { Request, Response, NextFunction } from 'express';
import {
  appDataCache,
  CACHE_PREFIXES,
  CACHE_TTL_SEGUNDOS,
  type DataCache,
} from '../cache/dataCache.js';
import type { ProdutoPublico } from '../repositories/produto.repository.js';
import {
  produtoService,
  type ListarProdutosResultado,
  type ProdutoService,
} from '../services/produto.service.js';
import {
  recomendacaoService,
  type RecomendacaoService,
  type ResultadoRecomendacoes,
} from '../services/recomendacao.service.js';
import { AppError } from '../utils/AppError.js';
import {
  listarProdutosQuerySchema,
  produtoIdParamSchema,
} from '../validators/catalog.validator.js';

export interface ProdutoControllerDeps {
  readonly produtoService?: Pick<ProdutoService, 'listar' | 'buscarPorId'>;
  readonly recomendacaoService?: RecomendacaoService;
  readonly cache?: DataCache;
}

function parseLimiteRecomendacao(raw: unknown): number {
  if (raw === undefined || raw === null || raw === '') return 4;
  const parsed = Number(Array.isArray(raw) ? raw[0] : raw);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 6) {
    throw new AppError('O parâmetro limite deve ser um número inteiro entre 1 e 6.', 400);
  }
  return parsed;
}

export function createProdutoController(deps?: ProdutoControllerDeps) {
  const service = deps?.produtoService ?? produtoService;
  const recService = deps?.recomendacaoService ?? recomendacaoService;
  const cache = deps?.cache;

  return {
    async listar(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const query = listarProdutosQuerySchema.parse(req.query);
        if (!cache) {
          const resultado = await service.listar(query);
          res.status(200).json(resultado);
          return;
        }

        const chave = `${CACHE_PREFIXES.PRODUTOS}lista:${JSON.stringify({
          page: query.page ?? 1,
          limit: query.limit ?? 10,
          technique: query.technique?.trim().toLowerCase() ?? null,
          hub: query.hub?.trim().toLowerCase() ?? null,
        })}`;

        const cached = await cache.get<ListarProdutosResultado>(chave);
        if (cached) {
          res.setHeader('X-Cache', 'HIT');
          res.setHeader('X-Cache-Store', cache.backend);
          res.status(200).json(cached);
          return;
        }

        const resultado = await service.listar(query);
        await cache.set(chave, resultado, CACHE_TTL_SEGUNDOS.PRODUTOS_LISTA);
        res.setHeader('X-Cache', 'MISS');
        res.setHeader('X-Cache-Store', cache.backend);
        res.status(200).json(resultado);
      } catch (err) {
        next(err);
      }
    },

    async detalhar(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const { id } = produtoIdParamSchema.parse(req.params);
        if (!cache) {
          const produto = await service.buscarPorId(id);
          if (!produto) {
            throw new AppError(`Produto com id '${id}' não encontrado.`, 404);
          }
          res.status(200).json(produto);
          return;
        }

        const chave = `${CACHE_PREFIXES.PRODUTOS}detalhe:${id}`;
        const cached = await cache.get<ProdutoPublico>(chave);
        if (cached) {
          res.setHeader('X-Cache', 'HIT');
          res.setHeader('X-Cache-Store', cache.backend);
          res.status(200).json(cached);
          return;
        }

        const produto = await service.buscarPorId(id);
        if (!produto) {
          throw new AppError(`Produto com id '${id}' não encontrado.`, 404);
        }

        await cache.set(chave, produto, CACHE_TTL_SEGUNDOS.PRODUTO_DETALHE);
        res.setHeader('X-Cache', 'MISS');
        res.setHeader('X-Cache-Store', cache.backend);
        res.status(200).json(produto);
      } catch (err) {
        next(err);
      }
    },

    async recomendar(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const { id } = produtoIdParamSchema.parse(req.params);
        const limite = parseLimiteRecomendacao(req.query.limite ?? req.query.limit);
        if (!cache) {
          const resultado = await recService.recomendarParaProduto(id, limite);
          res.status(200).json(resultado);
          return;
        }

        const chave = `${CACHE_PREFIXES.RECOMENDACOES}${id}:${limite}`;
        const cached = await cache.get<ResultadoRecomendacoes>(chave);
        if (cached) {
          res.setHeader('X-Cache', 'HIT');
          res.setHeader('X-Cache-Store', cache.backend);
          res.status(200).json(cached);
          return;
        }

        const resultado = await recService.recomendarParaProduto(id, limite);
        await cache.set(chave, resultado, CACHE_TTL_SEGUNDOS.RECOMENDACOES);
        res.setHeader('X-Cache', 'MISS');
        res.setHeader('X-Cache-Store', cache.backend);
        res.status(200).json(resultado);
      } catch (err) {
        next(err);
      }
    },
  };
}

export const produtoController = createProdutoController({ cache: appDataCache });
