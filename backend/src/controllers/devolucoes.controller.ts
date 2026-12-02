import type { NextFunction, Request, Response } from 'express';
import {
  devolucaoService,
  type DevolucaoService,
} from '../services/devolucao.service.js';
import { AppError } from '../utils/AppError.js';
import {
  confirmarRetornoFisicoBodySchema,
  devolucaoSubpedidoIdParamSchema,
  solicitarDevolucaoBodySchema,
} from '../validators/devolucao.validator.js';

export function createDevolucoesController(service: DevolucaoService = devolucaoService) {
  return {
    async listarMeusSubpedidos(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const usuarioId = req.auth?.userId;
        if (!usuarioId) {
          throw new AppError('Autenticação obrigatória para consultar devoluções.', 401);
        }

        const dados = await service.listarSubpedidosDoComprador(usuarioId);
        res.status(200).json({ dados });
      } catch (err) {
        next(err);
      }
    },

    async obterPorSubpedido(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const usuarioId = req.auth?.userId;
        if (!usuarioId) {
          throw new AppError('Autenticação obrigatória para consultar o subpedido.', 401);
        }

        const { subpedidoId } = devolucaoSubpedidoIdParamSchema.parse(req.params);
        const dados = await service.obterPorSubpedido(subpedidoId, usuarioId);
        res.status(200).json({ dados });
      } catch (err) {
        next(err);
      }
    },

    async solicitarDevolucao(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const usuarioId = req.auth?.userId;
        if (!usuarioId) {
          throw new AppError(
            'Autenticação obrigatória para solicitar devolução por arrependimento.',
            401,
          );
        }

        const { subpedidoId } = devolucaoSubpedidoIdParamSchema.parse(req.params);
        const { observacao } = solicitarDevolucaoBodySchema.parse(req.body);

        const dados = await service.solicitarDevolucaoPorArrependimento({
          subpedidoId,
          usuarioId,
          observacao,
        });

        res.status(201).json({
          mensagem:
            'Devolução por arrependimento aprovada automaticamente (CDC Art. 49). Código de postagem reversa gratuita emitido e repasse congelado.',
          dados,
        });
      } catch (err) {
        next(err);
      }
    },

    async confirmarRetornoFisico(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const usuarioId = req.auth?.userId;
        if (!usuarioId) {
          throw new AppError(
            'Autenticação obrigatória para confirmar o retorno físico da devolução.',
            401,
          );
        }

        const { subpedidoId } = devolucaoSubpedidoIdParamSchema.parse(req.params);
        const body = confirmarRetornoFisicoBodySchema.parse(req.body);

        const dados = await service.confirmarRetornoFisicoEEstornar({
          subpedidoId,
          usuarioId,
          codigoRastreioReverso: body.codigoRastreioReverso,
          pacoteIntegro: body.pacoteIntegro,
        });

        res.status(200).json({
          mensagem:
            'Retorno físico confirmado. Estorno integral (100%) processado ao comprador e repasse ao artesão cancelado definitivamente.',
          dados,
        });
      } catch (err) {
        next(err);
      }
    },
  };
}

export const devolucoesController = createDevolucoesController();
