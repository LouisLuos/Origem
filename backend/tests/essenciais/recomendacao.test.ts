import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { describe, it } from 'node:test';
import express from 'express';
import { InMemoryDataCache } from '../../src/cache/dataCache.js';
import { createHttpRecomendadorClient } from '../../src/integrations/recomendador.client.js';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import type { ProdutoPublico } from '../../src/repositories/produto.repository.js';
import { createProdutoRoutes } from '../../src/routes/produto.routes.js';
import {
  createRecomendacaoService,
  type ResultadoRecomendacoes,
} from '../../src/services/recomendacao.service.js';

const CATALOGO_STUB: ProdutoPublico[] = [
  {
    id: 'p01',
    title: 'Boneco de Barro Vitalino',
    artisan: 'Mestre José',
    artisanId: 'art-1',
    hub: 'Caruaru',
    technique: 'Barro/Cerâmica',
    price: 185,
    stock: 4,
    active: true,
    imageUrl: '',
    imageAlt: 'Boneco',
  },
  {
    id: 'p02',
    title: 'Casal de Retirantes',
    artisan: 'Mestre José',
    artisanId: 'art-1',
    hub: 'Caruaru',
    technique: 'Barro/Cerâmica',
    price: 210,
    stock: 3,
    active: true,
    imageUrl: '',
    imageAlt: 'Casal',
  },
  {
    id: 'p04',
    title: 'Moringa de Tracunhaém',
    artisan: 'Mestra Severina',
    artisanId: 'art-2',
    hub: 'Tracunhaém',
    technique: 'Barro/Cerâmica',
    price: 135,
    stock: 5,
    active: true,
    imageUrl: '',
    imageAlt: 'Moringa',
  },
  {
    id: 'p03',
    title: 'Peça Esgotada',
    artisan: 'Mestre José',
    artisanId: 'art-1',
    hub: 'Caruaru',
    technique: 'Barro/Cerâmica',
    price: 180,
    stock: 0,
    active: true,
    imageUrl: '',
    imageAlt: 'Esgotada',
  },
];

const produtoServiceStub = {
  async listar() {
    return {
      dados: CATALOGO_STUB,
      meta: {
        totalItens: CATALOGO_STUB.length,
        paginaAtual: 1,
        itensPorPagina: 100,
        totalPaginas: 1,
        temProxima: false,
        temAnterior: false,
      },
    };
  },
  async buscarPorId(id: string) {
    return CATALOGO_STUB.find((p) => p.id === id) ?? null;
  },
};

describe('Integração da Recomendação — GET /api/v1/produtos/:id/recomendacoes', () => {
  it('consome o serviço ia-recomendador via HTTP, diferencia origem real, exclui esgotados e aplica cache HIT/MISS', async () => {
    // Servidor HTTP simulado representando a resposta real do BentoML (`POST /recomendar`)
    const bentoApp = express();
    bentoApp.use(express.json());
    let chamadasBento = 0;
    bentoApp.post('/recomendar', (req, res) => {
      chamadasBento += 1;
      const { produto_id } = req.body as { produto_id?: string };
      if (produto_id !== 'p01') {
        res.status(404).json([{ error: `produto_inexistente: ${produto_id}` }]);
        return;
      }
      res.status(200).json({
        modelo: 'origem-recomendador:test-v1',
        items: [
          {
            product_id: 'p02',
            rank: 1,
            score: 0.94,
            similaridade: 0.95,
            coocorrencia: 0.9,
            motivos: ['mesma_tecnica', 'mesmo_polo', 'comprados_juntos'],
          },
          {
            product_id: 'p03', // esgotada -> deve ser filtrada pelo backend
            rank: 2,
            score: 0.88,
            similaridade: 0.9,
            coocorrencia: 0.5,
            motivos: ['mesma_tecnica'],
          },
          {
            product_id: 'p04',
            rank: 3,
            score: 0.72,
            similaridade: 0.75,
            coocorrencia: 0.4,
            motivos: ['mesma_tecnica'],
          },
        ],
      });
    });

    const bentoServer: Server = await new Promise((resolve) => {
      const s = bentoApp.listen(0, '127.0.0.1', () => resolve(s));
    });
    const bentoAddr = bentoServer.address();
    if (!bentoAddr || typeof bentoAddr === 'string') throw new Error('Porta Bento inválida.');

    const cache = new InMemoryDataCache();
    const client = createHttpRecomendadorClient({
      baseUrl: `http://127.0.0.1:${bentoAddr.port}`,
    });
    const recService = createRecomendacaoService({
      produtos: produtoServiceStub,
      recomendadorClient: client,
    });

    const apiApp = express();
    apiApp.use(
      '/api/v1/produtos',
      createProdutoRoutes({
        produtoService: produtoServiceStub,
        recomendacaoService: recService,
        cache,
      }),
    );
    apiApp.use(errorHandler);

    const apiServer: Server = await new Promise((resolve) => {
      const s = apiApp.listen(0, '127.0.0.1', () => resolve(s));
    });
    const apiAddr = apiServer.address();
    if (!apiAddr || typeof apiAddr === 'string') throw new Error('Porta API inválida.');

    try {
      const r1 = await fetch(`http://127.0.0.1:${apiAddr.port}/api/v1/produtos/p01/recomendacoes?limite=4`);
      assert.equal(r1.status, 200);
      assert.equal(r1.headers.get('x-cache'), 'MISS');
      const body1 = (await r1.json()) as ResultadoRecomendacoes;

      assert.equal(body1.origem, 'servico_ia_bentoml');
      assert.equal(body1.fallbackUtilizado, false);
      assert.equal(body1.modelo, 'origem-recomendador:test-v1');
      assert.equal(body1.dados.length, 2);
      assert.equal(body1.dados[0]?.id, 'p02');
      assert.deepEqual(body1.dados[0]?.motivos, ['mesma_tecnica', 'mesmo_polo', 'comprados_juntos']);
      assert.equal(body1.dados[1]?.id, 'p04');
      assert.equal(chamadasBento, 1);

      // 2ª chamada vem do cache (HIT) sem chamar BentoML novamente
      const r2 = await fetch(`http://127.0.0.1:${apiAddr.port}/api/v1/produtos/p01/recomendacoes?limite=4`);
      assert.equal(r2.status, 200);
      assert.equal(r2.headers.get('x-cache'), 'HIT');
      assert.equal(chamadasBento, 1);
    } finally {
      await new Promise<void>((resolve) => apiServer.close(() => resolve()));
      await new Promise<void>((resolve) => bentoServer.close(() => resolve()));
    }
  });

  it('aciona fallback acadêmico controlado e explícito quando ia-recomendador está indisponível e valida erros 400/404', async () => {
    const recService = createRecomendacaoService({
      produtos: produtoServiceStub,
      recomendadorClient: {
        async recomendar() {
          return { disponivel: false, motivo: 'SERVICO_IA_INDISPONIVEL' };
        },
      },
    });

    const apiApp = express();
    apiApp.use(
      '/api/v1/produtos',
      createProdutoRoutes({
        produtoService: produtoServiceStub,
        recomendacaoService: recService,
        cache: new InMemoryDataCache(),
      }),
    );
    apiApp.use(errorHandler);

    const server: Server = await new Promise((resolve) => {
      const s = apiApp.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Porta inválida.');
    const baseUrl = `http://127.0.0.1:${addr.port}/api/v1/produtos`;

    try {
      const res = await fetch(`${baseUrl}/p01/recomendacoes`);
      assert.equal(res.status, 200);
      const body = (await res.json()) as ResultadoRecomendacoes;

      assert.equal(body.origem, 'fallback_academico_backend');
      assert.equal(body.fallbackUtilizado, true);
      assert.ok(body.aviso && body.aviso.includes('fallback acadêmico'));
      assert.equal(body.dados.length, 2);
      assert.equal(body.dados[0]?.id, 'p02'); // mesma técnica + mesmo polo + mesma faixa
      assert.ok(body.dados[0]?.motivos.includes('mesma_tecnica'));
      assert.ok(body.dados[0]?.motivos.includes('mesmo_polo'));
      assert.ok(body.dados.every((d) => d.stock > 0 && d.id !== 'p01'));

      const res404 = await fetch(`${baseUrl}/inexistente/recomendacoes`);
      assert.equal(res404.status, 404);

      const res400 = await fetch(`${baseUrl}/p01/recomendacoes?limite=99`);
      assert.equal(res400.status, 400);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
