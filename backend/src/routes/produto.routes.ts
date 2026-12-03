import { Router } from 'express';
import {
  createProdutoController,
  produtoController,
  type ProdutoControllerDeps,
} from '../controllers/produto.controller.js';

export function createProdutoRoutes(deps?: ProdutoControllerDeps): Router {
  const router = Router();
  const controller = deps ? createProdutoController(deps) : produtoController;

  // GET /api/v1/produtos
  router.get('/', controller.listar);

  // GET /api/v1/produtos/:id/recomendacoes (deve vir antes de /:id)
  router.get('/:id/recomendacoes', controller.recomendar);

  // GET /api/v1/produtos/:id
  router.get('/:id', controller.detalhar);

  return router;
}

export const produtoRoutes = createProdutoRoutes();
