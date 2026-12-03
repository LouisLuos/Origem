import { Router } from 'express';
import { createArtesaoController } from '../controllers/artesao.controller.js';
import { createArtesaoImagensController } from '../controllers/artesaoImagens.controller.js';
import {
  createHabilitacaoArtesaoController,
  habilitacaoArtesaoController,
} from '../controllers/habilitacaoArtesao.controller.js';
import { createAuthMiddleware } from '../middlewares/auth.middleware.js';
import type { AuthIdentityProvider } from '../repositories/contracts/auth.contracts.js';
import { unconfiguredAuthIdentityProvider } from '../repositories/unconfiguredHu03.repository.js';
import type { ArtesaoService } from '../services/artesao.service.js';
import type { ArtesaoImagensService } from '../services/artesaoImagens.service.js';
import type { HabilitacaoArtesaoService } from '../services/habilitacaoArtesao.service.js';
import { jwtAuthIdentityProvider } from '../utils/authToken.util.js';

/** Caminho (relativo a /api/v1) das imagens do perfil do artesão autenticado. */
export const ARTESAO_IMAGENS_ROUTE_PATH = '/artesaos/me/imagens';

export interface ArtesaoRoutesDeps {
  readonly authProvider?: AuthIdentityProvider;
  readonly habilitacaoService?: HabilitacaoArtesaoService;
  readonly artesaoService?: ArtesaoService;
  readonly artesaoImagensService?: ArtesaoImagensService;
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
  const imagensController = createArtesaoImagensController(deps?.artesaoImagensService);

  // GET /api/v1/artesaos
  router.get('/', controller.listar);

  // POST /api/v1/artesaos/habilitacao (rota estática antes de /:id)
  router.post('/habilitacao', authenticate, habilitacaoController.habilitar);

  // Foto de perfil e capa do próprio artesão (HU-08). Rotas estáticas `/me` antes de `/:id`.
  // O corpo com a imagem em base64 é aceito pelo parser ampliado registrado em app.ts.
  router.get('/me/imagens', authenticate, imagensController.obter);
  router.put('/me/imagens/:tipo', authenticate, imagensController.enviar);
  router.delete('/me/imagens/:tipo', authenticate, imagensController.remover);

  // GET /api/v1/artesaos/:id/portfolio (HU-08 / TC07: acervo isolado + SEO cultural e Open Graph)
  router.get('/:id/portfolio', controller.portfolio);

  // GET /api/v1/artesaos/:id
  router.get('/:id', controller.detalhar);

  return router;
}

export const artesaoRoutes = createArtesaoRoutes({ authProvider: jwtAuthIdentityProvider });
