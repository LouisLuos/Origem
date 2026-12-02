import type { NextFunction, Request, Response } from 'express';
import type { StatusDisputaDominio } from '../repositories/contracts/disputas.contracts.js';
import { disputaService, type DisputaService } from '../services/disputa.service.js';
import { AppError } from '../utils/AppError.js';

const STATUS_DISPUTA_VALIDOS: readonly StatusDisputaDominio[] = [
  'ABERTA',
  'EM_ANALISE',
  'RESOLVIDA_SEGURO_FAVORAVEL',
  'RESOLVIDA_REJEITADA',
];

function obterUsuarioAutenticado(req: Request): string {
  const userId = req.auth?.userId;
  if (!userId) {
    throw new AppError('Autenticação obrigatória.', 401);
  }
  return userId;
}

export function createDisputasController(service: DisputaService = disputaService) {
  return {
    async listarSubpedidosElegiveis(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const compradorId = obterUsuarioAutenticado(req);
        const dados = await service.listarSubpedidosElegiveis(compradorId);
        res.status(200).json({ dados });
      } catch (err) {
        next(err);
      }
    },

    async abrir(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const compradorId = obterUsuarioAutenticado(req);
        const disputa = await service.abrirDisputaAvaria(compradorId, req.body);
        res.status(201).json({
          mensagem:
            'Sinistro registrado com sucesso. O subpedido entrou em disputa e o repasse Pix foi congelado para arbitragem.',
          dados: disputa,
        });
      } catch (err) {
        next(err);
      }
    },

    async listarMinhas(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const compradorId = obterUsuarioAutenticado(req);
        const dados = await service.listarMinhasDisputas(compradorId);
        res.status(200).json({ dados });
      } catch (err) {
        next(err);
      }
    },

    async buscarPorId(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const usuarioId = obterUsuarioAutenticado(req);
        const disputaId = String(req.params.disputaId ?? '').trim();
        if (!disputaId) {
          throw new AppError('Identificador da disputa é obrigatório.', 400);
        }
        const dados = await service.buscarDisputaPorId(usuarioId, disputaId);
        res.status(200).json({ dados });
      } catch (err) {
        next(err);
      }
    },

    async listarTodasAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const adminId = obterUsuarioAutenticado(req);
        const statusRaw = typeof req.query.status === 'string' ? req.query.status.trim() : undefined;
        let statusFiltro: StatusDisputaDominio | undefined;

        if (statusRaw) {
          if (!STATUS_DISPUTA_VALIDOS.includes(statusRaw as StatusDisputaDominio)) {
            throw new AppError('Filtro de status de disputa inválido.', 400);
          }
          statusFiltro = statusRaw as StatusDisputaDominio;
        }

        const dados = await service.listarTodasDisputasAdmin(adminId, statusFiltro);
        res.status(200).json({ dados });
      } catch (err) {
        next(err);
      }
    },

    async arbitrar(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const adminId = obterUsuarioAutenticado(req);
        const disputaId = String(req.params.disputaId ?? '').trim();
        if (!disputaId) {
          throw new AppError('Identificador da disputa é obrigatório.', 400);
        }
        const disputa = await service.arbitrarDisputa(adminId, disputaId, req.body);
        res.status(200).json({
          mensagem:
            disputa.status === 'RESOLVIDA_SEGURO_FAVORAVEL'
              ? 'Arbitragem concluída com cobertura do seguro: estorno integral ao comprador registrado e repasse ao artesão liberado.'
              : 'Arbitragem concluída: sinistro rejeitado e repasse retornado à custódia normal.',
          dados: disputa,
        });
      } catch (err) {
        next(err);
      }
    },
  };
}

export const disputasController = createDisputasController();
