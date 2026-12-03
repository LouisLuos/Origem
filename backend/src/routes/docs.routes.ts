import { Router, type Request, type Response } from 'express';
import { buildOpenApiSpec } from '../docs/openapi.spec.js';

function renderSwaggerHtml(specUrl: string): string {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Origem API — Documentação OpenAPI (Swagger)</title>
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui.css" />
  <style>
    body { margin: 0; background: #faf7f2; }
    .topbar { display: none; }
  </style>
</head>
<body>
  <div id="swagger-ui"></div>
  <noscript>
    <p>JavaScript necessário para renderizar o Swagger UI. Acesse a especificação bruta em <a href="${specUrl}">${specUrl}</a>.</p>
  </noscript>
  <script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
  <script>
    window.onload = function () {
      window.ui = SwaggerUIBundle({
        url: '${specUrl}',
        dom_id: '#swagger-ui',
        deepLinking: true,
        docExpansion: 'list',
        defaultModelsExpandDepth: 1
      });
    };
  </script>
</body>
</html>`;
}

export function createDocsRoutes(): Router {
  const router = Router();
  const spec = buildOpenApiSpec('/api/v1');

  // GET /api/v1/docs/openapi.json
  router.get('/openapi.json', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.status(200).json(spec);
  });

  // GET /api/v1/docs
  router.get('/', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.status(200).send(renderSwaggerHtml('/api/v1/docs/openapi.json'));
  });

  return router;
}

export const docsRoutes = createDocsRoutes();
