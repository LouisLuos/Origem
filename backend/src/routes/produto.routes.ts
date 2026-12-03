import { Router } from 'express';
import { appDataCache, type DataCache } from '../cache/dataCache.js';
import {
  createProdutoController,
  type ProdutoControllerDeps,
} from '../controllers/produto.controller.js';

export type ProdutoRoutesDeps = ProdutoControllerDeps & {
  readonly cache?: DataCache;
};

export function createProdutoRoutes(deps?: ProdutoRoutesDeps): Router {
  const router = Router();
  const controller = createProdutoController(deps);

  // GET /api/v1/produtos
  router.get('/', controller.listar);

  // GET /api/v1/produtos/:id/recomendacoes
  router.get('/:id/recomendacoes', controller.recomendar);

  // GET /api/v1/produtos/:id
  router.get('/:id', controller.detalhar);

  return router;
}

export const produtoRoutes = createProdutoRoutes({ cache: appDataCache });
