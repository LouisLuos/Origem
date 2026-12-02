import { Router } from 'express';
import { createSubpedidoController } from '../controllers/subpedido.controller.js';
import { createAuthMiddleware } from '../middlewares/auth.middleware.js';
import { createAtelierRbacMiddleware } from '../middlewares/rbac.middleware.js';
import type { AuthIdentityProvider } from '../repositories/contracts/auth.contracts.js';
import type { AtelieAutorizacaoRepository } from '../repositories/contracts/hu03.contracts.js';
import { prismaAtelieAutorizacaoRepository } from '../repositories/prismaHu03.repository.js';
import {
  unconfiguredAtelieAutorizacaoRepository,
  unconfiguredAuthIdentityProvider,
} from '../repositories/unconfiguredHu03.repository.js';
import type { SubpedidoEtiquetaService } from '../services/subpedidoEtiqueta.service.js';
import { jwtAuthIdentityProvider } from '../utils/authToken.util.js';
import { securityAuditService, type SecurityAuditService } from '../utils/securityAudit.util.js';

export const SUBPEDIDOS_ROUTE_PATH = '/atelies/:atelieId/subpedidos';

export interface SubpedidoRoutesDeps {
  readonly authProvider?: AuthIdentityProvider;
  readonly autorizacaoRepository?: AtelieAutorizacaoRepository;
  readonly auditService?: SecurityAuditService;
  readonly subpedidoService?: SubpedidoEtiquetaService;
}

/**
 * Rotas operacionais de subpedidos e emissão de etiquetas no escopo do ateliê (HU-12 / TC11).
 * Protegidas por RBAC contextual `GERENCIAR_ETIQUETAS` (permite titular e curador ativo).
 */
export function createSubpedidoRoutes(deps?: SubpedidoRoutesDeps): Router {
  const router = Router({ mergeParams: true });
  const authenticate = createAuthMiddleware(
    deps?.authProvider ?? unconfiguredAuthIdentityProvider,
  );
  const requireAtelierPermission = createAtelierRbacMiddleware({
    autorizacaoRepository: deps?.autorizacaoRepository ?? unconfiguredAtelieAutorizacaoRepository,
    auditService: deps?.auditService ?? securityAuditService,
  });
  const controller = createSubpedidoController(deps?.subpedidoService);

  // GET /api/v1/atelies/:atelieId/subpedidos
  router.get('/', authenticate, requireAtelierPermission('GERENCIAR_ETIQUETAS'), controller.listar);

  // POST /api/v1/atelies/:atelieId/subpedidos/:subpedidoId/guia-fragil/aceite
  router.post(
    '/:subpedidoId/guia-fragil/aceite',
    authenticate,
    requireAtelierPermission('GERENCIAR_ETIQUETAS'),
    controller.aceitarGuiaFragil,
  );

  // POST e GET /api/v1/atelies/:atelieId/subpedidos/:subpedidoId/etiqueta
  router.post(
    '/:subpedidoId/etiqueta',
    authenticate,
    requireAtelierPermission('GERENCIAR_ETIQUETAS'),
    controller.emitirEtiqueta,
  );
  router.get(
    '/:subpedidoId/etiqueta',
    authenticate,
    requireAtelierPermission('GERENCIAR_ETIQUETAS'),
    controller.emitirEtiqueta,
  );

  return router;
}

export const subpedidoRoutes = createSubpedidoRoutes({
  authProvider: jwtAuthIdentityProvider,
  autorizacaoRepository: prismaAtelieAutorizacaoRepository,
});
