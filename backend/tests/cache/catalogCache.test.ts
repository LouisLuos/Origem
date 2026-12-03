import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { describe, it } from 'node:test';
import express from 'express';
import {
  createCatalogCache,
  type CacheRedisAdapter,
  type CatalogCache,
} from '../../src/cache/catalogCache.js';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import type { CatalogoFtsRepository, ItemCatalogoFts } from '../../src/repositories/catalogoFts.repository.js';
import { createCatalogoRoutes } from '../../src/routes/catalogo.routes.js';
import { createProdutoRoutes } from '../../src/routes/produto.routes.js';
import { CatalogoService } from '../../src/services/catalogo.service.js';
import { ProdutoService } from '../../src/services/produto.service.js';
import { createPecaService } from '../../src/services/peca.service.js';
import { createReservaEstoqueService } from '../../src/services/reservaEstoque.service.js';

async function withServer<T>(
  setup: (app: express.Express) => void,
  run: (baseUrl: string) => Promise<T>,
): Promise<T> {
  const app = express();
  setup(app);
  app.use(errorHandler);

  const server: Server = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });

  try {
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Endereço inválido.');
    return await run(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

describe('Cache de Dados — MISS, HIT, TTL, invalidação e fallback memória/Redis', () => {
  it('retorna X-Cache: MISS na primeira consulta, X-Cache: HIT na segunda e expira após TTL em GET /api/v1/catalogo', async () => {
    let tempoAtualMs = 1_000_000;
    let chamadasBanco = 0;
    let estoqueAtual = 5;

    const repoFake: CatalogoFtsRepository = {
      async buscar() {
        chamadasBanco += 1;
        const item: ItemCatalogoFts = {
          id: 'peca-cache-1',
          title: 'Boneco de Barro',
          artisan: 'Mestre Severino',
          artisanId: 'art-1',
          hub: 'Alto do Moura',
          polo: 'Alto do Moura',
          technique: 'Cerâmica Figurativa',
          tipologia: 'Cerâmica Figurativa',
          price: 150,
          stock: estoqueAtual,
          isFragil: true,
          active: true,
          imageUrl: '',
          imageAlt: 'Boneco de Barro',
          rank: 0.9,
        };
        return { itens: [item], totalItens: 1 };
      },
    };

    const cache: CatalogCache = createCatalogCache({
      redisAdapter: null,
      ttlSeconds: 30,
      now: () => tempoAtualMs,
    });
    const service = new CatalogoService(repoFake);

    await withServer(
      (app) => {
        app.use('/api/v1/catalogo', createCatalogoRoutes({ catalogoService: service, cache }));
      },
      async (baseUrl) => {
        // 1ª chamada -> MISS
        const r1 = await fetch(`${baseUrl}/api/v1/catalogo?q=barro`);
        assert.equal(r1.status, 200);
        assert.equal(r1.headers.get('x-cache'), 'MISS');
        assert.equal(r1.headers.get('x-cache-store'), 'memory');
        assert.equal(chamadasBanco, 1);

        // 2ª chamada dentro do TTL -> HIT (não acessa banco novamente)
        tempoAtualMs += 10_000;
        const r2 = await fetch(`${baseUrl}/api/v1/catalogo?q=barro`);
        assert.equal(r2.status, 200);
        assert.equal(r2.headers.get('x-cache'), 'HIT');
        assert.equal(chamadasBanco, 1);

        // Avança além do TTL (30s) -> MISS e recarrega dado atualizado
        estoqueAtual = 3;
        tempoAtualMs += 25_000;
        const r3 = await fetch(`${baseUrl}/api/v1/catalogo?q=barro`);
        assert.equal(r3.status, 200);
        assert.equal(r3.headers.get('x-cache'), 'MISS');
        assert.equal(chamadasBanco, 2);
        const body3 = (await r3.json()) as { dados: Array<{ stock: number }> };
        assert.equal(body3.dados[0]?.stock, 3);
      },
    );
  });

  it('invalida o cache automaticamente após atualização de produto/estoque e após reserva de estoque', async () => {
    let chamadasProdutos = 0;
    let estoque = 10;

    class ProdutoServiceStub extends ProdutoService {
      override async listar() {
        chamadasProdutos += 1;
        return {
          dados: [
            {
              id: 'peca-1',
              title: 'Vaso de Barro',
              artisan: 'Mestre Severino',
              artisanId: 'art-1',
              hub: 'Caruaru',
              technique: 'Cerâmica Figurativa',
              price: 120,
              stock: estoque,
              active: true,
              imageUrl: '',
              imageAlt: 'Vaso de Barro',
            },
          ],
          meta: { totalItens: 1, paginaAtual: 1, totalPaginas: 1, itensPorPagina: 10 },
        };
      }
    }

    const cache = createCatalogCache({ redisAdapter: null, ttlSeconds: 120 });
    const pecaService = createPecaService({
      cache,
      repository: {
        criarComFotos: async () => {
          throw new Error('não usado');
        },
        atualizarEstoque: async () => {
          estoque = 7;
          return {
            id: 'peca-1',
            atelieId: 'atelie-1',
            titulo: 'Vaso de Barro',
            descricao: 'Vaso',
            tipologia: 'Cerâmica Figurativa',
            preco: 120,
            pesoGramas: 500,
            comprimentoCm: 20,
            larguraCm: 20,
            alturaCm: 20,
            isFragil: true,
            quantidadeEstoque: estoque,
            status: 'DISPONIVEL',
            fotos: [],
            criadoEm: new Date(),
            atualizadoEm: new Date(),
          };
        },
      },
    });

    const reservaService = createReservaEstoqueService({
      cache,
      repository: {
        criarGrupoReserva: async () => {
          estoque = 6;
          return {
            grupoId: 'g-1',
            usuarioId: 'u-1',
            idempotencyKey: 'k-1',
            idempotente: false,
            criadoEm: new Date(),
            expiraEm: new Date(Date.now() + 900_000),
            ttlMinutos: 15,
            itens: [],
          };
        },
        listarReservasUsuario: async () => [],
        cancelarPorGrupo: async () => ({
          grupoId: 'g-1',
          usuarioId: 'u-1',
          jaFinalizada: false,
          itensCancelados: 1,
          unidadesDevolvidas: 1,
          itens: [],
        }),
        cancelarReservaItem: async () => ({
          grupoId: 'g-1',
          usuarioId: 'u-1',
          jaFinalizada: false,
          itensCancelados: 1,
          unidadesDevolvidas: 1,
          itens: [],
        }),
        confirmarPorGrupo: async () => ({
          grupoId: 'g-1',
          usuarioId: 'u-1',
          jaConfirmada: false,
          itensConfirmados: 1,
          itens: [],
        }),
        expirarReservasVencidas: async () => ({ reservasExpiradas: 0, unidadesDevolvidas: 0 }),
      },
    });

    await withServer(
      (app) => {
        app.use(
          '/api/v1/produtos',
          createProdutoRoutes({ produtoService: new ProdutoServiceStub(), cache }),
        );
      },
      async (baseUrl) => {
        // MISS -> HIT
        const r1 = await fetch(`${baseUrl}/api/v1/produtos`);
        assert.equal(r1.headers.get('x-cache'), 'MISS');
        const r2 = await fetch(`${baseUrl}/api/v1/produtos`);
        assert.equal(r2.headers.get('x-cache'), 'HIT');
        assert.equal(chamadasProdutos, 1);

        // Alteração de estoque via pecaService invalida cache
        await pecaService.atualizarEstoque('atelie-1', 'peca-1', {
          modo: 'ABSOLUTO',
          quantidadeEstoque: 7,
        });

        const r3 = await fetch(`${baseUrl}/api/v1/produtos`);
        assert.equal(r3.headers.get('x-cache'), 'MISS');
        const b3 = (await r3.json()) as { dados: Array<{ stock: number }> };
        assert.equal(b3.dados[0]?.stock, 7);
        assert.equal(chamadasProdutos, 2);

        // Nova leitura volta a ser HIT
        const r4 = await fetch(`${baseUrl}/api/v1/produtos`);
        assert.equal(r4.headers.get('x-cache'), 'HIT');

        // Reserva de estoque invalida cache
        await reservaService.reservar('u-1', {
          idempotencyKey: 'k-1',
          payloadHash: 'hash',
          itens: [{ pecaId: 'peca-1', quantidade: 1 }],
        });

        const r5 = await fetch(`${baseUrl}/api/v1/produtos`);
        assert.equal(r5.headers.get('x-cache'), 'MISS');
        const b5 = (await r5.json()) as { dados: Array<{ stock: number }> };
        assert.equal(b5.dados[0]?.stock, 6);
        assert.equal(chamadasProdutos, 3);
      },
    );
  });

  it('usa store Redis quando disponível e faz fallback silencioso para memória se Redis falhar', async () => {
    const redisMap = new Map<string, string>();
    let redisOnline = true;
    const redisFake: CacheRedisAdapter = {
      async get(key) {
        if (!redisOnline) throw new Error('ECONNREFUSED');
        return redisMap.get(key) ?? null;
      },
      async set(key, value) {
        if (!redisOnline) throw new Error('ECONNREFUSED');
        redisMap.set(key, value);
      },
      async incr(key) {
        if (!redisOnline) throw new Error('ECONNREFUSED');
        const next = Number.parseInt(redisMap.get(key) ?? '1', 10) + 1;
        redisMap.set(key, String(next));
        return next;
      },
    };

    const cache = createCatalogCache({ redisAdapter: redisFake, ttlSeconds: 60 });
    let execucoes = 0;

    const first = await cache.getOrSet('produtos:p1', async () => {
      execucoes += 1;
      return { ok: true, seq: execucoes };
    });
    assert.equal(first.status, 'MISS');
    assert.equal(first.store, 'redis');

    const second = await cache.getOrSet('produtos:p1', async () => {
      execucoes += 1;
      return { ok: true, seq: execucoes };
    });
    assert.equal(second.status, 'HIT');
    assert.equal(second.store, 'redis');
    assert.equal(execucoes, 1);

    await cache.invalidate();
    const third = await cache.getOrSet('produtos:p1', async () => {
      execucoes += 1;
      return { ok: true, seq: execucoes };
    });
    assert.equal(third.status, 'MISS');
    assert.equal(third.store, 'redis');
    assert.equal(execucoes, 2);

    // Simula queda do Redis -> fallback automático para memória sem erro
    redisOnline = false;
    const fourth = await cache.getOrSet('produtos:p1', async () => {
      execucoes += 1;
      return { ok: true, seq: execucoes };
    });
    assert.equal(fourth.status, 'MISS');
    assert.equal(fourth.store, 'memory');

    const fifth = await cache.getOrSet('produtos:p1', async () => {
      execucoes += 1;
      return { ok: true, seq: execucoes };
    });
    assert.equal(fifth.status, 'HIT');
    assert.equal(fifth.store, 'memory');
  });
});
