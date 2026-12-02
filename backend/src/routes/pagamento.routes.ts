import { Router } from 'express';
import { createPedidoPagamentoController } from '../controllers/pedidoPagamento.controller.js';
import { createAuthMiddleware } from '../middlewares/auth.middleware.js';
import type { AuthIdentityProvider } from '../repositories/contracts/auth.contracts.js';
import { unconfiguredAuthIdentityProvider } from '../repositories/unconfiguredHu03.repository.js';
import type { CheckoutPagamentoService } from '../services/checkoutPagamento.service.js';
import { jwtAuthIdentityProvider } from '../utils/authToken.util.js';

export interface PagamentoRoutesDeps {
  readonly service?: CheckoutPagamentoService;
  readonly authProvider?: AuthIdentityProvider;
}

export function createPagamentoRoutes(deps?: PagamentoRoutesDeps): Router {
  const router = Router();
  const controller = createPedidoPagamentoController(deps?.service);
  const authenticate = createAuthMiddleware(
    deps?.authProvider ?? unconfiguredAuthIdentityProvider,
  );

  // Autenticação estritamente por assinatura/segredo oficial do provedor de pagamento (sem JWT de usuário)
  router.post('/webhook/:gateway', controller.receberWebhook);

  // Endpoint exclusivo de demonstração acadêmica local (local_sandbox, proibido em produção)
  router.post('/sandbox/simular-webhook', authenticate, controller.simularWebhookSandbox);

  return router;
}

export const pagamentoRoutes = createPagamentoRoutes({
  authProvider: jwtAuthIdentityProvider,
});
