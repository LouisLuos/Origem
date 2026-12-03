import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { describe, it } from 'node:test';
import express from 'express';
import {
  InMemoryDataCache,
  invalidarCacheCatalogo,
  RedisWithMemoryFallbackDataCache,
} from '../../src/cache/dataCache.js';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import type { ProdutoPublico } from '../../src/repositories/produto.repository.js';
import { createCatalogoRoutes } from '../../src/routes/catalogo.routes.js';
import { createProdutoRoutes } from '../../src/routes/produto.routes.js';
import { CatalogoService } from '../../src/services/catalogo.service.js';
import { createRecomendacaoService } from '../../src/services/recomendacao.service.js';

const PRODUTO_DEMO: ProdutoPublico = {
  id: '40000000-0000-4000-8000-000000000001',
  title: 'Trio de Forrozeiros em Barro',
  artisan: 'Mestre José',
  artisanId: 'art-1',
  hub: 'Caruaru',
  technique: 'Barro/Cerâmica',
  price: 185,
  stock: 5,
  active: true,
  imageUrl: 'https://cdn.origem.local/trio.jpg',
  imageAlt: 'Trio de Forrozeiros em Barro',
};

describe('Cache acadêmico (DataCache) — HIT, MISS, TTL, fallback em memória e invalidação', () => {
  it('armazena, recupera, expira após TTL e invalida seletivamente por prefixo no InMemoryDataCache', async () => {
    let agoraMs = 1_700_000_000_000;
    const cache = new InMemoryDataCache(() => agoraMs);

    assert.equal(cache.backend, 'memory_fallback');
    assert.equal(await cache.get('produtos:lista:1'), null);

    await cache.set('produtos:lista:1', { ok: true }, 30);
    await cache.set('catalogo:q:barro', { ok: true }, 30);
    assert.deepEqual(await cache.get('produtos:lista:1'), { ok: true });

    // Avança 31s -> expirado pelo TTL
    agoraMs += 31_000;
    assert.equal(await cache.get('produtos:lista:1'), null);

    // Regrava e invalida apenas prefixo produtos:
    await cache.set('produtos:lista:1', { ok: 1 }, 60);
    await cache.set('produtos:detalhe:1', { ok: 2 }, 60);
    await cache.set('catalogo:q:barro', { ok: 3 }, 60);

    const removidos = await cache.invalidatePrefix('produtos:');
    assert.equal(removidos, 2);
    assert.equal(await cache.get('produtos:lista:1'), null);
    assert.equal(await cache.get('produtos:detalhe:1'), null);
    assert.deepEqual(await cache.get('catalogo:q:barro'), { ok: 3 });
  });

  it('usa fallback controlado em memória quando REDIS_URL não está configurado', async () => {
    const cache = new RedisWithMemoryFallbackDataCache({ redisUrl: undefined });
    assert.equal(cache.backend, 'memory_fallback');
    await cache.set('teste:chave', { valor: 42 }, 60);
    assert.deepEqual(await cache.get('teste:chave'), { valor: 42 });
    await cache.close();
  });

  it('retorna X-Cache: MISS na 1ª consulta, HIT na 2ª e MISS novamente após invalidação em /produtos e /catalogo', async () => {
    let chamadasProdutos = 0;
    let chamadasCatalogo = 0;
    const cache = new InMemoryDataCache();

    const produtoServiceStub = {
      async listar() {
        chamadasProdutos += 1;
        return {
          dados: [PRODUTO_DEMO],
          meta: {
            totalItens: 1,
            paginaAtual: 1,
            itensPorPagina: 10,
            totalPaginas: 1,
            temProxima: false,
            temAnterior: false,
          },
        };
      },
      async buscarPorId(id: string) {
        chamadasProdutos += 1;
        return id === PRODUTO_DEMO.id ? PRODUTO_DEMO : null;
      },
    };

    const catalogoServiceStub = new CatalogoService({
      async buscar() {
        chamadasCatalogo += 1;
        return {
          itens: [
            {
              ...PRODUTO_DEMO,
              polo: 'Caruaru',
              tipologia: 'Barro/Cerâmica',
              isFragil: true,
              rank: 0.9,
            },
          ],
          totalItens: 1,
        };
      },
    });

    const recomendacaoServiceStub = createRecomendacaoService({
      produtos: produtoServiceStub,
      recomendadorClient: {
        async recomendar() {
          return { disponivel: false, motivo: 'TESTE' };
        },
      },
    });

    const app = express();
    app.use(
      '/api/v1/produtos',
      createProdutoRoutes({
        produtoService: produtoServiceStub,
        recomendacaoService: recomendacaoServiceStub,
        cache,
      }),
    );
    app.use(
      '/api/v1/catalogo',
      createCatalogoRoutes({
        catalogoService: catalogoServiceStub,
        cache,
      }),
    );
    app.use(errorHandler);

    const server: Server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Porta inválida.');
    const baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

    try {
      const r1 = await fetch(`${baseUrl}/produtos`);
      assert.equal(r1.status, 200);
      assert.equal(r1.headers.get('x-cache'), 'MISS');
      assert.equal(r1.headers.get('x-cache-store'), 'memory_fallback');
      assert.equal(chamadasProdutos, 1);

      const r2 = await fetch(`${baseUrl}/produtos`);
      assert.equal(r2.status, 200);
      assert.equal(r2.headers.get('x-cache'), 'HIT');
      assert.equal(chamadasProdutos, 1);

      const c1 = await fetch(`${baseUrl}/catalogo?q=barro`);
      assert.equal(c1.status, 200);
      assert.equal(c1.headers.get('x-cache'), 'MISS');
      assert.equal(chamadasCatalogo, 1);

      const c2 = await fetch(`${baseUrl}/catalogo?q=barro`);
      assert.equal(c2.status, 200);
      assert.equal(c2.headers.get('x-cache'), 'HIT');
      assert.equal(chamadasCatalogo, 1);

      // Invalida após alteração relevante -> volta a ser MISS
      await invalidarCacheCatalogo(cache);

      const r3 = await fetch(`${baseUrl}/produtos`);
      assert.equal(r3.status, 200);
      assert.equal(r3.headers.get('x-cache'), 'MISS');
      assert.equal(chamadasProdutos, 2);

      const c3 = await fetch(`${baseUrl}/catalogo?q=barro`);
      assert.equal(c3.status, 200);
      assert.equal(c3.headers.get('x-cache'), 'MISS');
      assert.equal(chamadasCatalogo, 2);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
