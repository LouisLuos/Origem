import { Router } from 'express';
import { appDataCache, type DataCache } from '../cache/dataCache.js';
import { createCatalogoController } from '../controllers/catalogo.controller.js';
import type { CatalogoService } from '../services/catalogo.service.js';

export interface CatalogoRoutesDeps {
  readonly catalogoService?: CatalogoService;
  readonly cache?: DataCache;
}

export function createCatalogoRoutes(deps?: CatalogoRoutesDeps): Router {
  const router = Router();
  const controller = createCatalogoController(deps?.catalogoService, deps?.cache);

  // GET /api/v1/catalogo?q=...&polo=...&tipologia=...
  router.get('/', controller.listar);

  return router;
}

export const catalogoRoutes = createCatalogoRoutes({ cache: appDataCache });
