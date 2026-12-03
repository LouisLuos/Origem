import type { NextFunction, Request, Response } from 'express';
import {
  buildCatalogCacheKey,
  catalogCache,
  createCatalogCache,
  type CatalogCache,
} from '../cache/catalogCache.js';
import { catalogoService, type CatalogoService } from '../services/catalogo.service.js';
import { listarCatalogoQuerySchema } from '../validators/catalog.validator.js';

export function createCatalogoController(
  service: CatalogoService = catalogoService,
  cache?: CatalogCache,
) {
  const effectiveCache =
    cache ?? (service === catalogoService ? catalogCache : createCatalogCache({ redisAdapter: null }));

  return {
    async listar(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const query = listarCatalogoQuerySchema.parse(req.query);
        const cacheKey = buildCatalogCacheKey('catalogo:listar', query);
        const { data, status, store } = await effectiveCache.getOrSet(cacheKey, () =>
          service.listar(query),
        );
        res.setHeader('X-Cache', status);
        res.setHeader('X-Cache-Store', store);
        res.status(200).json(data);
      } catch (err) {
        next(err);
      }
    },
  };
}

export const catalogoController = createCatalogoController(catalogoService, catalogCache);
