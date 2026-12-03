import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { describe, it } from 'node:test';
import express from 'express';
import { createDocsRoutes } from '../../src/routes/docs.routes.js';
import type { OpenApiDocument } from '../../src/docs/openapi.spec.js';

async function comServidorDocs<T>(executar: (baseUrl: string) => Promise<T>): Promise<T> {
  const app = express();
  app.use('/api/v1/docs', createDocsRoutes());

  const server: Server = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });

  try {
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Endereço inválido.');
    return await executar(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

describe('Documentação Swagger/OpenAPI — GET /api/v1/docs e /api/v1/docs/openapi.json', () => {
  it('serve interface Swagger UI em GET /api/v1/docs', async () => {
    await comServidorDocs(async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/docs`);
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type') ?? '', /text\/html/i);

      const html = await res.text();
      assert.match(html, /SwaggerUIBundle/);
      assert.match(html, /\/api\/v1\/docs\/openapi\.json/);
    });
  });

  it('serve especificação OpenAPI 3.0.3 válida cobrindo todos os fluxos da demonstração', async () => {
    await comServidorDocs(async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/docs/openapi.json`);
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type') ?? '', /application\/json/i);

      const spec = (await res.json()) as OpenApiDocument;
      assert.equal(spec.openapi, '3.0.3');
      assert.equal(spec.info.title, 'Origem Marketplace API');

      const securitySchemes = (spec.components as { securitySchemes?: Record<string, unknown> })
        .securitySchemes;
      assert.ok(securitySchemes?.cookieAuth);
      assert.ok(securitySchemes?.bearerAuth);

      const paths = Object.keys(spec.paths);
      const esperados = [
        '/auth/register',
        '/auth/login',
        '/auth/me',
        '/auth/logout',
        '/auth/forgot-password',
        '/auth/reset-password',
        '/produtos',
        '/produtos/{id}',
        '/catalogo',
        '/produtos/{id}/recomendacoes',
        '/enderecos',
        '/enderecos/{enderecoId}',
        '/enderecos/{enderecoId}/principal',
        '/estoque/reservas',
        '/estoque/reservas/minhas',
        '/estoque/reservas/{grupoId}/cancelar',
        '/estoque/reservas/{grupoId}/confirmar',
        '/pedidos/cotar-frete',
        '/pedidos/checkout',
        '/pagamentos/webhook/{gateway}',
        '/pedidos/meus',
        '/pedidos/{pedidoId}',
        '/notificacoes/minhas',
      ];

      for (const pathItem of esperados) {
        assert.ok(paths.includes(pathItem), `Path obrigatório ausente no OpenAPI: ${pathItem}`);
      }
    });
  });
});
