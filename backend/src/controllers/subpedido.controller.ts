import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import {
  subpedidoEtiquetaService,
  type SubpedidoEtiquetaService,
} from '../services/subpedidoEtiqueta.service.js';
import { AppError } from '../utils/AppError.js';
import { atelieIdParamSchema } from '../validators/hu03.validator.js';

const subpedidoIdParamSchema = z.object({
  subpedidoId: z.string().trim().min(1, 'Identificador de subpedido obrigatório.'),
});

export function createSubpedidoController(
  service: SubpedidoEtiquetaService = subpedidoEtiquetaService,
) {
  return {
    async listar(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const { atelieId } = atelieIdParamSchema.parse(req.params);
        const dados = await service.listarPorAtelie(atelieId);
        res.status(200).json({ dados });
      } catch (err) {
        next(err);
      }
    },

    async aceitarGuiaFragil(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const usuarioId = req.auth?.userId;
        if (!usuarioId) {
          throw new AppError('Autenticação obrigatória para confirmar o guia de embalagem.', 401);
        }
        const { atelieId } = atelieIdParamSchema.parse(req.params);
        const { subpedidoId } = subpedidoIdParamSchema.parse(req.params);
        const resultado = await service.aceitarGuiaEmbalagemFragil({
          atelieId,
          subpedidoId,
          usuarioId,
        });
        res.status(200).json(resultado);
      } catch (err) {
        next(err);
      }
    },

    async emitirEtiqueta(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const { atelieId } = atelieIdParamSchema.parse(req.params);
        const { subpedidoId } = subpedidoIdParamSchema.parse(req.params);
        const etiqueta = await service.emitirEtiqueta({ atelieId, subpedidoId });
        res.status(200).json({ etiqueta });
      } catch (err) {
        next(err);
      }
    },
  };
}

export const subpedidoController = createSubpedidoController();
