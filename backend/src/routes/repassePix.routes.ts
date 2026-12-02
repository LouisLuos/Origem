import { Router } from 'express';
import { createRepassePixController } from '../controllers/repassePix.controller.js';
import { createAuthMiddleware } from '../middlewares/auth.middleware.js';
import { createAtelierRbacMiddleware } from '../middlewares/rbac.middleware.js';
import type { AuthIdentityProvider } from '../repositories/contracts/auth.contracts.js';
import type { AtelieAutorizacaoRepository } from '../repositories/contracts/hu03.contracts.js';
import { prismaAtelieAutorizacaoRepository } from '../repositories/prismaHu03.repository.js';
import {
  unconfiguredAtelieAutorizacaoRepository,
  unconfiguredAuthIdentityProvider,
} from '../repositories/unconfiguredHu03.repository.js';
import type { RepassePixService } from '../services/repassePix.service.js';
import { jwtAuthIdentityProvider } from '../utils/authToken.util.js';
import { securityAuditService, type SecurityAuditService } from '../utils/securityAudit.util.js';

export const REPASSES_PIX_ROUTE_PATH = '/repasses';

export interface RepassePixRoutesDeps {
  readonly authProvider?: AuthIdentityProvider;
  readonly autorizacaoRepository?: AtelieAutorizacaoRepository;
  readonly auditService?: SecurityAuditService;
  readonly repasseService?: RepassePixService;
}

/**
 * Rotas financeiras de custódia D+7 e liquidação automatizada via Pix (HU-14 / TC13).
 * Extrato do ateliê protegido por RBAC `CONSULTAR_DADOS_FINANCEIROS` (exclusivo do artesão titular).
 */
export function createRepassePixRoutes(deps?: RepassePixRoutesDeps): Router {
  const router = Router();
  const authenticate = createAuthMiddleware(
    deps?.authProvider ?? unconfiguredAuthIdentityProvider,
  );
  const requireAtelierPermission = createAtelierRbacMiddleware({
    autorizacaoRepository: deps?.autorizacaoRepository ?? unconfiguredAtelieAutorizacaoRepository,
    auditService: deps?.auditService ?? securityAuditService,
  });
  const controller = createRepassePixController(deps?.repasseService);

  // GET /api/v1/repasses/atelies/:atelieId — Extrato financeiro exclusivo do artesão titular (Invariante 5.5)
  router.get(
    '/atelies/:atelieId',
    authenticate,
    requireAtelierPermission('CONSULTAR_DADOS_FINANCEIROS'),
    controller.listarExtratoAtelie,
  );

  // POST /api/v1/repasses/subpedidos/:subpedidoId/entrega — Confirmação de entrega e contagem D+7 (Cenário 2)
  router.post('/subpedidos/:subpedidoId/entrega', authenticate, controller.registrarEntrega);

  // POST /api/v1/repasses/subpedidos/:subpedidoId/congelar — Congelamento por disputa (Cenário 4)
  router.post('/subpedidos/:subpedidoId/congelar', authenticate, controller.congelarPorDisputa);

  // POST /api/v1/repasses/liquidar-diario — Acionamento da rotina diária de liquidação Pix (ADMIN — Cenário 3)
  router.post('/liquidar-diario', authenticate, controller.executarLiquidacaoDiaria);

  return router;
}

export const repassePixRoutes = createRepassePixRoutes({
  authProvider: jwtAuthIdentityProvider,
  autorizacaoRepository: prismaAtelieAutorizacaoRepository,
});
