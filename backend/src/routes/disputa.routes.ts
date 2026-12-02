import { Router } from 'express';
import { createDisputasController } from '../controllers/disputas.controller.js';
import { createAuthMiddleware } from '../middlewares/auth.middleware.js';
import type { AuthIdentityProvider } from '../repositories/contracts/auth.contracts.js';
import { unconfiguredAuthIdentityProvider } from '../repositories/unconfiguredHu03.repository.js';
import type { DisputaService } from '../services/disputa.service.js';
import { jwtAuthIdentityProvider } from '../utils/authToken.util.js';

export const DISPUTAS_ROUTE_PATH = '/disputas';

export interface DisputaRoutesDeps {
  readonly authProvider?: AuthIdentityProvider;
  readonly disputaService?: DisputaService;
}

/**
 * Rotas de gestão de avarias em transporte (48h) e arbitragem administrativa (HU-15 / TC14).
 */
export function createDisputaRoutes(deps?: DisputaRoutesDeps): Router {
  const router = Router();
  const authenticate = createAuthMiddleware(
    deps?.authProvider ?? unconfiguredAuthIdentityProvider,
  );
  const controller = createDisputasController(deps?.disputaService);

  // Comprador: consulta subpedidos elegíveis e abre/acompanha disputas (T-DIS-02)
  router.get('/subpedidos-elegiveis', authenticate, controller.listarSubpedidosElegiveis);
  router.get('/', authenticate, controller.listarMinhas);
  router.post('/', authenticate, controller.abrir);

  // Administrador: listagem global e arbitragem de laudo/estorno (T-DIS-03)
  router.get('/admin/todas', authenticate, controller.listarTodasAdmin);
  router.post('/:disputaId/arbitragem', authenticate, controller.arbitrar);

  // Visualização detalhada de uma disputa (comprador titular ou administrador)
  router.get('/:disputaId', authenticate, controller.buscarPorId);

  return router;
}

export const disputaRoutes = createDisputaRoutes({
  authProvider: jwtAuthIdentityProvider,
});
