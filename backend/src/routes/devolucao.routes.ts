import { Router } from 'express';
import { createDevolucoesController } from '../controllers/devolucoes.controller.js';
import { createAuthMiddleware } from '../middlewares/auth.middleware.js';
import type { AuthIdentityProvider } from '../repositories/contracts/auth.contracts.js';
import { unconfiguredAuthIdentityProvider } from '../repositories/unconfiguredHu03.repository.js';
import type { DevolucaoService } from '../services/devolucao.service.js';
import { jwtAuthIdentityProvider } from '../utils/authToken.util.js';

export interface DevolucaoRoutesDeps {
  readonly authProvider?: AuthIdentityProvider;
  readonly devolucaoService?: DevolucaoService;
}

/**
 * Rotas do Direito de Arrependimento em 7 dias corridos (CDC Art. 49 — HU-16 / TC15).
 */
export function createDevolucaoRoutes(deps?: DevolucaoRoutesDeps): Router {
  const router = Router();
  const authenticate = createAuthMiddleware(
    deps?.authProvider ?? unconfiguredAuthIdentityProvider,
  );
  const controller = createDevolucoesController(deps?.devolucaoService);

  // GET /api/v1/devolucoes/meus-subpedidos
  router.get('/meus-subpedidos', authenticate, controller.listarMeusSubpedidos);

  // GET /api/v1/devolucoes/subpedidos/:subpedidoId
  router.get('/subpedidos/:subpedidoId', authenticate, controller.obterPorSubpedido);

  // POST /api/v1/devolucoes/subpedidos/:subpedidoId/solicitar
  router.post('/subpedidos/:subpedidoId/solicitar', authenticate, controller.solicitarDevolucao);

  // POST /api/v1/devolucoes/subpedidos/:subpedidoId/confirmar-retorno
  router.post(
    '/subpedidos/:subpedidoId/confirmar-retorno',
    authenticate,
    controller.confirmarRetornoFisico,
  );

  return router;
}

export const devolucaoRoutes = createDevolucaoRoutes({
  authProvider: jwtAuthIdentityProvider,
});
