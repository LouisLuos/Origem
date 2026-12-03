import type { Request, Response, NextFunction } from 'express';
import {
  buildCatalogCacheKey,
  catalogCache,
  createCatalogCache,
  type CatalogCache,
} from '../cache/catalogCache.js';
import { produtoService, type ProdutoService } from '../services/produto.service.js';
import {
  recomendacaoService,
  type RecomendacaoService,
} from '../services/recomendacao.service.js';
import { AppError } from '../utils/AppError.js';
import {
  listarProdutosQuerySchema,
  produtoIdParamSchema,
  recomendacoesQuerySchema,
} from '../validators/catalog.validator.js';

export interface ProdutoControllerDeps {
  readonly produtoService?: ProdutoService;
  readonly recomendacaoService?: RecomendacaoService;
  readonly cache?: CatalogCache;
}

export function createProdutoController(deps: ProdutoControllerDeps = {}) {
  const svc = deps.produtoService ?? produtoService;
  const recSvc = deps.recomendacaoService ?? recomendacaoService;
  const effectiveCache =
    deps.cache ??
    (svc === produtoService && recSvc === recomendacaoService
      ? catalogCache
      : createCatalogCache({ redisAdapter: null }));

  return {
    async listar(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const query = listarProdutosQuerySchema.parse(req.query);
        const cacheKey = buildCatalogCacheKey('produtos:listar', query);
        const { data, status, store } = await effectiveCache.getOrSet(cacheKey, () =>
          svc.listar(query),
        );
        res.setHeader('X-Cache', status);
        res.setHeader('X-Cache-Store', store);
        res.status(200).json(data);
      } catch (err) {
        next(err);
      }
    },

    async detalhar(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const { id } = produtoIdParamSchema.parse(req.params);
        const cacheKey = buildCatalogCacheKey('produtos:detalhar', { id });
        const { data: produto, status, store } = await effectiveCache.getOrSet(cacheKey, async () => {
          const encontrado = await svc.buscarPorId(id);
          if (!encontrado) {
            throw new AppError(`Produto com id '${id}' não encontrado.`, 404);
          }
          return encontrado;
        });

        res.setHeader('X-Cache', status);
        res.setHeader('X-Cache-Store', store);
        res.status(200).json(produto);
      } catch (err) {
        next(err);
      }
    },

    async recomendar(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const { id } = produtoIdParamSchema.parse(req.params);
        const { limite } = recomendacoesQuerySchema.parse(req.query);
        const resultado = await recSvc.recomendar(id, limite);
        res.status(200).json(resultado);
      } catch (err) {
        next(err);
      }
    },
  };
}

export const produtoController = createProdutoController({
  produtoService,
  recomendacaoService,
  cache: catalogCache,
});
