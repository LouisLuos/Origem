import { Router, type Request, type Response } from 'express';
import { openApiSpec } from '../docs/openapi.spec.js';

function renderSwaggerHtml(specUrl: string): string {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Origem API — Swagger / OpenAPI 3.0</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5.18.2/swagger-ui.css" />
  <style>
    body { margin: 0; background: #faf8f5; font-family: system-ui, -apple-system, sans-serif; }
    .origem-banner { background: #2c1e1a; color: #f6efe9; padding: 12px 24px; font-size: 13px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; }
    .origem-banner a { color: #e89b74; text-decoration: underline; }
  </style>
</head>
<body>
  <div class="origem-banner">
    <span><strong>Origem Marketplace API (OpenAPI 3.0.3)</strong> · Documentação interativa oficial</span>
    <a href="${specUrl}">Baixar openapi.json</a>
  </div>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5.18.2/swagger-ui-bundle.js"></script>
  <script>
    window.onload = function () {
      if (window.SwaggerUIBundle) {
        window.SwaggerUIBundle({
          url: ${JSON.stringify(specUrl)},
          dom_id: '#swagger-ui',
          deepLinking: true,
          persistAuthorization: true,
        });
      } else {
        document.getElementById('swagger-ui').innerHTML =
          '<p style="padding:24px">Swagger UI offline. Consulte a especificação JSON em <a href="${specUrl}">${specUrl}</a>.</p>';
      }
    };
  </script>
</body>
</html>`;
}

export function createDocsRoutes(): Router {
  const router = Router();

  router.get('/openapi.json', (_req: Request, res: Response) => {
    res.status(200).json(openApiSpec);
  });

  router.get('/', (_req: Request, res: Response) => {
    res.status(200).type('html').send(renderSwaggerHtml('/api/v1/docs/openapi.json'));
  });

  return router;
}

export const docsRoutes = createDocsRoutes();
