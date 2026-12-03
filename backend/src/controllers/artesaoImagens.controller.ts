import type { NextFunction, Request, Response } from 'express';
import {
  artesaoImagensService,
  type ArtesaoImagensService,
} from '../services/artesaoImagens.service.js';
import { AppError } from '../utils/AppError.js';
import {
  enviarImagemArtesaoBodySchema,
  tipoImagemArtesaoParamSchema,
} from '../validators/artesaoImagens.validator.js';

function exigirUsuario(req: Request): string {
  const usuarioId = req.auth?.userId;
  if (!usuarioId) {
    throw new AppError('Autenticação obrigatória para gerenciar o perfil público.', 401);
  }
  return usuarioId;
}

/** Foto de perfil e capa da página pública do artesão (HU-08 / T-MES-03). */
export function createArtesaoImagensController(service: ArtesaoImagensService = artesaoImagensService) {
  return {
    async obter(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const dados = await service.obter(exigirUsuario(req));
        res.status(200).json({ dados });
      } catch (err) {
        next(err);
      }
    },

    async enviar(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const usuarioId = exigirUsuario(req);
        const { tipo } = tipoImagemArtesaoParamSchema.parse(req.params);
        const imagem = enviarImagemArtesaoBodySchema.parse(req.body);
        const dados = await service.enviar({ usuarioId, tipo, imagem });
        res.status(200).json({ dados });
      } catch (err) {
        next(err);
      }
    },

    async remover(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const usuarioId = exigirUsuario(req);
        const { tipo } = tipoImagemArtesaoParamSchema.parse(req.params);
        const dados = await service.remover({ usuarioId, tipo });
        res.status(200).json({ dados });
      } catch (err) {
        next(err);
      }
    },
  };
}
