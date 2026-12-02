import { Router } from 'express';
import { createCatalogoController } from '../controllers/catalogo.controller.js';
import type { CatalogoService } from '../services/catalogo.service.js';

export interface CatalogoRoutesDeps {
  readonly catalogoService?: CatalogoService;
}

export function createCatalogoRoutes(deps?: CatalogoRoutesDeps): Router {
  const router = Router();
  const controller = createCatalogoController(deps?.catalogoService);

  // GET /api/v1/catalogo?q=...&polo=...&tipologia=...
  router.get('/', controller.listar);

  return router;
}

export const catalogoRoutes = createCatalogoRoutes();
