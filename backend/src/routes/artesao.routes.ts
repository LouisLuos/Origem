import { Router } from 'express';
import { createArtesaoController } from '../controllers/artesao.controller.js';
import {
  createHabilitacaoArtesaoController,
  habilitacaoArtesaoController,
} from '../controllers/habilitacaoArtesao.controller.js';
import { createAuthMiddleware } from '../middlewares/auth.middleware.js';
import type { AuthIdentityProvider } from '../repositories/contracts/auth.contracts.js';
import { unconfiguredAuthIdentityProvider } from '../repositories/unconfiguredHu03.repository.js';
import type { ArtesaoService } from '../services/artesao.service.js';
import type { HabilitacaoArtesaoService } from '../services/habilitacaoArtesao.service.js';
import { jwtAuthIdentityProvider } from '../utils/authToken.util.js';

export interface ArtesaoRoutesDeps {
  readonly authProvider?: AuthIdentityProvider;
  readonly habilitacaoService?: HabilitacaoArtesaoService;
  readonly artesaoService?: ArtesaoService;
}

export function createArtesaoRoutes(deps?: ArtesaoRoutesDeps): Router {
  const router = Router();
  const authenticate = createAuthMiddleware(
    deps?.authProvider ?? unconfiguredAuthIdentityProvider,
  );
  const habilitacaoController = deps?.habilitacaoService
    ? createHabilitacaoArtesaoController(deps.habilitacaoService)
    : habilitacaoArtesaoController;
  const controller = createArtesaoController(deps?.artesaoService);

  // GET /api/v1/artesaos
  router.get('/', controller.listar);

  // POST /api/v1/artesaos/habilitacao (rota estática antes de /:id)
  router.post('/habilitacao', authenticate, habilitacaoController.habilitar);

  // GET /api/v1/artesaos/:id/portfolio (HU-08 / TC07: acervo isolado + SEO cultural e Open Graph)
  router.get('/:id/portfolio', controller.portfolio);

  // GET /api/v1/artesaos/:id
  router.get('/:id', controller.detalhar);

  return router;
}

export const artesaoRoutes = createArtesaoRoutes({ authProvider: jwtAuthIdentityProvider });
