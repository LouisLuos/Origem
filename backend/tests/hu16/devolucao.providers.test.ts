import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import {
  HttpEstornoGatewayProvider,
  HttpLogisticaReversaProvider,
} from '../../src/integrations/devolucao.providers.js';

describe('HU-16 — provedores HTTP configuráveis de devolução', () => {
  let server: http.Server;
  let endpoint: string;

  before(async () => {
    server = http.createServer((req, res) => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/reverse-labels') {
        res.statusCode = 201;
        res.end(JSON.stringify({
          codigoPostagemReversa: 'COR-REV-HTTP123',
          prazoPostagemReversaEm: '2026-12-12T12:00:00.000Z',
        }));
        return;
      }
      if (req.url === '/refunds') {
        res.statusCode = 200;
        res.end(JSON.stringify({
          referenciaEstorno: 'EST-HTTP-123',
          valorEstornado: 275,
        }));
        return;
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ message: 'not found' }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    endpoint = `http://127.0.0.1:${address.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });

  it('emite código reverso e estorno via endpoints HTTP com payload idempotente', async () => {
    const logistica = new HttpLogisticaReversaProvider(endpoint, 'token', 2_000);
    const etiqueta = await logistica.gerarCodigoPostagemPrePago({
      subpedidoId: 'subpedido-1',
      pedidoId: 'pedido-1',
      atelieId: 'atelie-1',
      solicitadaEm: new Date('2026-12-02T12:00:00.000Z'),
    });
    assert.equal(etiqueta.codigoPostagemReversa, 'COR-REV-HTTP123');

    const estorno = new HttpEstornoGatewayProvider(endpoint, 'token', 2_000);
    const resultado = await estorno.processarEstornoIntegral({
      subpedidoId: 'subpedido-1',
      pedidoId: 'pedido-1',
      compradorId: 'comprador-1',
      valorIntegral: 275,
    });
    assert.equal(resultado.referenciaEstorno, 'EST-HTTP-123');
    assert.equal(resultado.valorEstornado, 275);
    assert.equal(resultado.percentualReembolso, 100);
  });
});
