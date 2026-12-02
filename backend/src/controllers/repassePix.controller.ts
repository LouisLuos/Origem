import type { NextFunction, Request, Response } from 'express';
import { repassePixService, type RepassePixService } from '../services/repassePix.service.js';
import { AppError } from '../utils/AppError.js';

function obterUsuarioAutenticado(req: Request): string {
  const userId = req.auth?.userId;
  if (!userId) {
    throw new AppError('Autenticação obrigatória.', 401);
  }
  return userId;
}

export function createRepassePixController(service: RepassePixService = repassePixService) {
  return {
    async listarExtratoAtelie(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const atelieId = String(req.params.atelieId ?? '').trim();
        if (!atelieId) {
          throw new AppError('Identificador do ateliê é obrigatório.', 400);
        }
        const dados = await service.listarExtratoAtelie(atelieId);
        res.status(200).json({ dados });
      } catch (err) {
        next(err);
      }
    },

    async registrarEntrega(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const subpedidoId = String(req.params.subpedidoId ?? '').trim();
        if (!subpedidoId) {
          throw new AppError('Identificador do subpedido é obrigatório.', 400);
        }
        const dados = await service.confirmarEntregaEIniciarJanelaD7(subpedidoId, req.body);
        res.status(200).json({
          mensagem: 'Entrega confirmada e janela de custódia D+7 iniciada.',
          dados,
        });
      } catch (err) {
        next(err);
      }
    },

    async congelarPorDisputa(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const subpedidoId = String(req.params.subpedidoId ?? '').trim();
        if (!subpedidoId) {
          throw new AppError('Identificador do subpedido é obrigatório.', 400);
        }
        const dados = await service.congelarPorDisputa(subpedidoId, req.body);
        res.status(200).json({
          mensagem: 'Repasse congelado imediatamente por abertura de disputa.',
          dados,
        });
      } catch (err) {
        next(err);
      }
    },

    async executarLiquidacaoDiaria(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const adminId = obterUsuarioAutenticado(req);
        const dados = await service.executarRotinaDiariaLiquidacao(adminId);
        res.status(200).json({
          mensagem: `Rotina de liquidação Pix executada: ${dados.liquidados} repasse(s) liquidado(s).`,
          dados,
        });
      } catch (err) {
        next(err);
      }
    },
  };
}

export const repassePixController = createRepassePixController();
