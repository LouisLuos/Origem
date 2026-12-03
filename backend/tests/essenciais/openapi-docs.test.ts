import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { describe, it } from 'node:test';
import express from 'express';
import { createDocsRoutes } from '../../src/routes/docs.routes.js';

describe('Documentação OpenAPI 3.0 / Swagger UI (/api/v1/docs)', () => {
  it('serve Swagger UI em HTML e especificação OpenAPI 3.0.3 cobrindo todos os módulos exigidos', async () => {
    const app = express();
    app.use('/api/v1/docs', createDocsRoutes());

    const server: Server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Porta inválida.');
    const baseUrl = `http://127.0.0.1:${addr.port}/api/v1/docs`;

    try {
      const htmlRes = await fetch(baseUrl);
      assert.equal(htmlRes.status, 200);
      assert.match(htmlRes.headers.get('content-type') ?? '', /text\/html/i);
      const html = await htmlRes.text();
      assert.ok(html.includes('swagger-ui'));
      assert.ok(html.includes('/api/v1/docs/openapi.json'));

      const jsonRes = await fetch(`${baseUrl}/openapi.json`);
      assert.equal(jsonRes.status, 200);
      const spec = (await jsonRes.json()) as {
        openapi: string;
        components: { securitySchemes: Record<string, unknown> };
        paths: Record<string, unknown>;
      };

      assert.equal(spec.openapi, '3.0.3');
      assert.ok(spec.components.securitySchemes.cookieAuth);
      assert.ok(spec.components.securitySchemes.bearerAuth);

      const obrigatorias = [
        '/health',
        '/auth/register',
        '/auth/login',
        '/auth/me',
        '/auth/forgot-password',
        '/auth/reset-password',
        '/catalogo',
        '/produtos',
        '/produtos/{id}/recomendacoes',
        '/enderecos',
        '/enderecos/{enderecoId}/principal',
        '/estoque/reservas',
        '/pedidos/cotar-frete',
        '/pedidos/checkout',
        '/pagamentos/sandbox/simular-webhook',
        '/pedidos/meus',
        '/atelies/{atelieId}/subpedidos',
        '/notificacoes/minhas',
      ];

      for (const rota of obrigatorias) {
        assert.ok(spec.paths[rota], `Rota obrigatória ausente no OpenAPI: ${rota}`);
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
