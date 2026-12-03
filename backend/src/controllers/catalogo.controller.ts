import type { NextFunction, Request, Response } from 'express';
import {
  appDataCache,
  CACHE_PREFIXES,
  CACHE_TTL_SEGUNDOS,
  type DataCache,
} from '../cache/dataCache.js';
import {
  catalogoService,
  type CatalogoService,
  type ListarCatalogoResultado,
} from '../services/catalogo.service.js';
import { listarCatalogoQuerySchema } from '../validators/catalog.validator.js';

export function createCatalogoController(
  service: CatalogoService = catalogoService,
  cache?: DataCache,
) {
  return {
    async listar(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const query = listarCatalogoQuerySchema.parse(req.query);
        if (!cache) {
          const resultado = await service.listar(query);
          res.status(200).json(resultado);
          return;
        }

        const chave = `${CACHE_PREFIXES.CATALOGO}${JSON.stringify({
          page: query.page ?? 1,
          limit: query.limit ?? 20,
          q: query.q?.trim().toLowerCase() ?? null,
          polo: query.polo?.trim().toLowerCase() ?? null,
          tipologia: query.tipologia?.trim().toLowerCase() ?? null,
        })}`;

        const cached = await cache.get<ListarCatalogoResultado>(chave);
        if (cached) {
          res.setHeader('X-Cache', 'HIT');
          res.setHeader('X-Cache-Store', cache.backend);
          res.status(200).json(cached);
          return;
        }

        const resultado = await service.listar(query);
        await cache.set(chave, resultado, CACHE_TTL_SEGUNDOS.CATALOGO_FTS);
        res.setHeader('X-Cache', 'MISS');
        res.setHeader('X-Cache-Store', cache.backend);
        res.status(200).json(resultado);
      } catch (err) {
        next(err);
      }
    },
  };
}

export const catalogoController = createCatalogoController(catalogoService, appDataCache);
