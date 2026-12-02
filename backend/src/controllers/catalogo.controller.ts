import type { NextFunction, Request, Response } from 'express';
import { catalogoService, type CatalogoService } from '../services/catalogo.service.js';
import { listarCatalogoQuerySchema } from '../validators/catalog.validator.js';

export function createCatalogoController(service: CatalogoService = catalogoService) {
  return {
    async listar(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const query = listarCatalogoQuerySchema.parse(req.query);
        const resultado = await service.listar(query);
        res.status(200).json(resultado);
      } catch (err) {
        next(err);
      }
    },
  };
}

export const catalogoController = createCatalogoController();
