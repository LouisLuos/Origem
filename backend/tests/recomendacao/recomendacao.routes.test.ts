import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { describe, it } from 'node:test';
import express from 'express';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import type { ProdutoPublico } from '../../src/repositories/produto.repository.js';
import { createProdutoRoutes } from '../../src/routes/produto.routes.js';
import {
  createRecomendacaoService,
  type CatalogoRecomendacaoRepository,
  type ResultadoRecomendacoes,
} from '../../src/services/recomendacao.service.js';

const CATALOGO_TESTE: readonly ProdutoPublico[] = [
  {
    id: 'p01',
    title: 'Boneco de barro Vitalino',
    artisan: 'Mestre Severino',
    artisanId: 'art-1',
    hub: 'Alto do Moura',
    technique: 'Cerâmica Figurativa',
    price: 150,
    stock: 4,
    active: true,
    imageUrl: '',
    imageAlt: 'Boneco de barro Vitalino',
  },
  {
    id: 'p02',
    title: 'Cena de forró em barro',
    artisan: 'Mestre Severino',
    artisanId: 'art-1',
    hub: 'Alto do Moura',
    technique: 'Cerâmica Figurativa',
    price: 170,
    stock: 3,
    active: true,
    imageUrl: '',
    imageAlt: 'Cena de forró em barro',
  },
  {
    id: 'p03',
    title: 'Vaso de barro esgotado',
    artisan: 'Dona Lourdes',
    artisanId: 'art-2',
    hub: 'Alto do Moura',
    technique: 'Cerâmica Figurativa',
    price: 140,
    stock: 0,
    active: true,
    imageUrl: '',
    imageAlt: 'Vaso de barro esgotado',
  },
  {
    id: 'p04',
    title: 'Leão de cerâmica',
    artisan: 'Mestre Zé',
    artisanId: 'art-3',
    hub: 'Tracunhaém',
    technique: 'Cerâmica Figurativa',
    price: 160,
    stock: 5,
    active: true,
    imageUrl: '',
    imageAlt: 'Leão de cerâmica',
  },
  {
    id: 'p06',
    title: 'Gibão de couro',
    artisan: 'Seu Expedito',
    artisanId: 'art-4',
    hub: 'Alto do Moura',
    technique: 'Couro',
    price: 190,
    stock: 2,
    active: true,
    imageUrl: '',
    imageAlt: 'Gibão de couro',
  },
  {
    id: 'p07',
    title: 'Xilogravura Lampião',
    artisan: 'Ateliê Bezerros',
    artisanId: 'art-5',
    hub: 'Bezerros',
    technique: 'Xilogravura',
    price: 90,
    stock: 8,
    active: true,
    imageUrl: '',
    imageAlt: 'Xilogravura Lampião',
  },
];

function criarRepoFake(): CatalogoRecomendacaoRepository {
  return {
    async findAll() {
      return [...CATALOGO_TESTE];
    },
    async findById(id) {
      return CATALOGO_TESTE.find((item) => item.id === id) ?? null;
    },
  };
}

async function comServidor<T>(
  service: ReturnType<typeof createRecomendacaoService>,
  executar: (baseUrl: string) => Promise<T>,
): Promise<T> {
  const app = express();
  app.use('/api/v1/produtos', createProdutoRoutes({ recomendacaoService: service }));
  app.use(errorHandler);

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

describe('HU-24 · GET /api/v1/produtos/:id/recomendacoes (IA + timeout + fallback acadêmico)', () => {
  it('consome o serviço ia-recomendador e retorna origem=ia quando disponível', async () => {
    let urlChamada = '';
    const service = createRecomendacaoService({
      repository: criarRepoFake(),
      iaBaseUrl: 'http://ia-teste.local:3002',
      timeoutMs: 1000,
      fetchFn: async (url) => {
        urlChamada = url;
        return new Response(
          JSON.stringify({
            modelo: 'origem-recomendador:v1',
            items: [
              {
                product_id: 'p02',
                score: 0.98,
                similaridade: 0.95,
                coocorrencia: 1.0,
                motivos: ['mesma_tecnica', 'mesmo_polo', 'comprados_juntos'],
              },
              {
                product_id: 'p03', // esgotado -> deve ser filtrado
                score: 0.9,
                motivos: ['mesma_tecnica'],
              },
              {
                product_id: 'p04',
                score: 0.81,
                similaridade: 0.85,
                coocorrencia: 0.7,
                motivos: ['mesma_tecnica', 'comprados_juntos'],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });

    await comServidor(service, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/produtos/p01/recomendacoes?limite=4`);
      assert.equal(res.status, 200);
      const body = (await res.json()) as ResultadoRecomendacoes;

      assert.equal(urlChamada, 'http://ia-teste.local:3002/recomendar');
      assert.equal(body.origem, 'ia');
      assert.equal(body.fallback, false);
      assert.equal(body.modelo, 'origem-recomendador:v1');
      assert.equal(body.motivoFallback, null);
      assert.deepEqual(
        body.dados.map((item) => item.id),
        ['p02', 'p04'],
      );
      assert.ok(body.dados.every((item) => item.id !== 'p01' && item.stock > 0));
    });
  });

  it('aciona fallback acadêmico quando o serviço ia-recomendador estoura timeout', async () => {
    const service = createRecomendacaoService({
      repository: criarRepoFake(),
      iaBaseUrl: 'http://ia-lenta.local:3002',
      timeoutMs: 120,
      fetchFn: async (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('The operation was aborted due to timeout');
            err.name = 'TimeoutError';
            reject(err);
          });
        }),
    });

    await comServidor(service, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/produtos/p01/recomendacoes?limite=3`);
      assert.equal(res.status, 200);
      const body = (await res.json()) as ResultadoRecomendacoes;

      assert.equal(body.origem, 'fallback_academico');
      assert.equal(body.fallback, true);
      assert.equal(body.motivoFallback, 'timeout_ia');
      assert.equal(body.dados.length, 3);
      assert.equal(body.dados[0]?.id, 'p02');
      assert.ok(body.dados.every((item) => item.id !== 'p01' && item.id !== 'p03'));
    });
  });

  it('aciona fallback acadêmico quando o serviço ia-recomendador está indisponível e retorna 404 para produto inexistente', async () => {
    const service = createRecomendacaoService({
      repository: criarRepoFake(),
      iaBaseUrl: 'http://ia-offline.local:3002',
      fetchFn: async () => {
        throw new Error('connect ECONNREFUSED');
      },
    });

    await comServidor(service, async (baseUrl) => {
      const okRes = await fetch(`${baseUrl}/api/v1/produtos/p01/recomendacoes`);
      assert.equal(okRes.status, 200);
      const okBody = (await okRes.json()) as ResultadoRecomendacoes;
      assert.equal(okBody.origem, 'fallback_academico');
      assert.equal(okBody.fallback, true);
      assert.equal(okBody.motivoFallback, 'servico_ia_indisponivel');
      assert.ok(okBody.dados.length > 0);

      const notFoundRes = await fetch(`${baseUrl}/api/v1/produtos/nao-existe/recomendacoes`);
      assert.equal(notFoundRes.status, 404);
    });
  });
});
