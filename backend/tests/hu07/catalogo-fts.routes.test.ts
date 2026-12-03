import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { describe, it } from 'node:test';
import express from 'express';
import { createCatalogoController } from '../../src/controllers/catalogo.controller.js';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import type {
  BuscarCatalogoFtsInput,
  CatalogoFtsRepository,
  ItemCatalogoFts,
} from '../../src/repositories/catalogoFts.repository.js';
import { createCatalogoRoutes } from '../../src/routes/catalogo.routes.js';
import { CatalogoService, type ListarCatalogoResultado } from '../../src/services/catalogo.service.js';

const ACERVO_FAKE: readonly ItemCatalogoFts[] = [
  {
    id: 'peca-trac-1',
    title: 'Caboclo de Maracatu em Barro Queimado',
    artisan: 'Mestra Ana',
    artisanId: 'art-1',
    hub: 'Tracunhaém',
    polo: 'Tracunhaém',
    technique: 'Barro/Cerâmica',
    tipologia: 'Barro/Cerâmica',
    price: 220,
    stock: 2,
    isFragil: true,
    active: true,
    imageUrl: 'https://cdn.origem.pe/trac-1.webp',
    imageAlt: 'Caboclo de Maracatu em Barro Queimado',
    description: 'Escultura de maracatu rural moldada em barro de Tracunhaém.',
    rank: 0.9125,
  },
  {
    id: 'peca-trac-2',
    title: 'Jarra de Barro Tradicional',
    artisan: 'Mestra Ana',
    artisanId: 'art-1',
    hub: 'Tracunhaém',
    polo: 'Tracunhaém',
    technique: 'Barro/Cerâmica',
    tipologia: 'Barro/Cerâmica',
    price: 140,
    stock: 4,
    isFragil: true,
    active: true,
    imageUrl: 'https://cdn.origem.pe/trac-2.webp',
    imageAlt: 'Jarra de Barro Tradicional',
    description: 'Peça utilitária inspirada nas cores do maracatu pernambucano.',
    rank: 0.421,
  },
  {
    id: 'peca-caru-1',
    title: 'Maracatu de Barro do Alto do Moura',
    artisan: 'Mestre João',
    artisanId: 'art-2',
    hub: 'Caruaru',
    polo: 'Caruaru',
    technique: 'Barro/Cerâmica',
    tipologia: 'Barro/Cerâmica',
    price: 190,
    stock: 1,
    isFragil: true,
    active: true,
    imageUrl: 'https://cdn.origem.pe/caru-1.webp',
    imageAlt: 'Maracatu de Barro do Alto do Moura',
    description: 'Cerâmica figurativa de Caruaru.',
    rank: 0.88,
  },
  {
    id: 'peca-beze-1',
    title: 'Xilogravura de Papangu',
    artisan: 'Mestre Carlos',
    artisanId: 'art-3',
    hub: 'Bezerros',
    polo: 'Bezerros',
    technique: 'Xilogravura',
    tipologia: 'Xilogravura',
    price: 110,
    stock: 5,
    isFragil: false,
    active: true,
    imageUrl: 'https://cdn.origem.pe/beze-1.webp',
    imageAlt: 'Xilogravura de Papangu',
    description: 'Matriz entalhada em madeira com temática de carnaval.',
    rank: 0.1,
  },
];

function criarRepositorioFtsFake(chamadas: BuscarCatalogoFtsInput[]): CatalogoFtsRepository {
  return {
    async buscar(input) {
      chamadas.push(input);
      let filtrado = [...ACERVO_FAKE];

      if (input.polos.length > 0) {
        const polos = input.polos.map((p) => p.toLowerCase());
        filtrado = filtrado.filter((item) => polos.includes(item.polo.toLowerCase()));
      }

      if (input.tipologias.length > 0) {
        const tipologias = input.tipologias.map((t) => t.toLowerCase());
        filtrado = filtrado.filter((item) => tipologias.includes(item.tipologia.toLowerCase()));
      }

      if (input.q) {
        const termos = input.q
          .toLowerCase()
          .split(/\s+/)
          .filter(Boolean);
        filtrado = filtrado.filter((item) => {
          const texto = `${item.title} ${item.description ?? ''} ${item.tipologia}`.toLowerCase();
          return termos.every((t) => texto.includes(t));
        });
      }

      filtrado.sort((a, b) => b.rank - a.rank);

      const offset = (input.page - 1) * input.limit;
      return {
        itens: filtrado.slice(offset, offset + input.limit),
        totalItens: filtrado.length,
      };
    },
  };
}

async function comServidor<T>(
  service: CatalogoService,
  executar: (baseUrl: string) => Promise<T>,
): Promise<T> {
  const app = express();
  const controller = createCatalogoController(service);
  app.use('/api/v1/catalogo', createCatalogoRoutes({ catalogoService: service }));
  app.get('/api/catalogo', controller.listar);
  app.use(errorHandler);

  const server: Server = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });

  try {
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Endereço de teste inválido.');
    }
    return await executar(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

describe('HU-07 / TC06 — Catálogo FTS com filtros de polo, tipologia e ranqueamento ts_rank', () => {
  it('combina q=maracatu+barro e polo=Tracunhaém com ranqueamento decrescente em /api/catalogo e /api/v1/catalogo', async () => {
    const chamadas: BuscarCatalogoFtsInput[] = [];
    const service = new CatalogoService(criarRepositorioFtsFake(chamadas));

    await comServidor(service, async (baseUrl) => {
      for (const rota of [
        '/api/catalogo?q=maracatu+barro&polo=Tracunha%C3%A9m',
        '/api/v1/catalogo?q=maracatu+barro&polo=Tracunha%C3%A9m',
      ]) {
        const res = await fetch(`${baseUrl}${rota}`);
        assert.equal(res.status, 200);

        const body = (await res.json()) as ListarCatalogoResultado;
        assert.equal(body.meta.mecanismoBusca, 'postgresql_fts_gin_ts_rank');
        assert.equal(body.meta.filtros.q, 'maracatu barro');
        assert.deepEqual(body.meta.filtros.polos, ['Tracunhaém']);
        assert.equal(body.meta.totalItens, 2);
        assert.ok(body.meta.tempoExecucaoMs < 150);

        assert.equal(body.dados.length, 2);
        assert.ok(body.dados.every((item) => item.polo === 'Tracunhaém'));
        assert.equal(body.dados[0]?.id, 'peca-trac-1');
        assert.equal(body.dados[1]?.id, 'peca-trac-2');
        assert.ok((body.dados[0]?.rank ?? 0) > (body.dados[1]?.rank ?? 0));
      }
    });

    assert.equal(chamadas.length, 2);
    assert.equal(chamadas[0]?.q, 'maracatu barro');
    assert.deepEqual(chamadas[0]?.polos, ['Tracunhaém']);
  });

  it('aceita aliases hub e technique e rejeita paginação inválida com HTTP 400', async () => {
    const chamadas: BuscarCatalogoFtsInput[] = [];
    const service = new CatalogoService(criarRepositorioFtsFake(chamadas));

    await comServidor(service, async (baseUrl) => {
      const okRes = await fetch(`${baseUrl}/api/v1/catalogo?hub=Bezerros&technique=Xilogravura`);
      assert.equal(okRes.status, 200);
      const okBody = (await okRes.json()) as ListarCatalogoResultado;
      assert.equal(okBody.dados.length, 1);
      assert.equal(okBody.dados[0]?.id, 'peca-beze-1');

      const badRes = await fetch(`${baseUrl}/api/v1/catalogo?page=0`);
      assert.equal(badRes.status, 400);
    });
  });
  it('aceita seleção múltipla de polos (OR) combinada com tipologia (AND)', async () => {
    const chamadas: BuscarCatalogoFtsInput[] = [];
    const service = new CatalogoService(criarRepositorioFtsFake(chamadas));

    await comServidor(service, async (baseUrl) => {
      const res = await fetch(
        `${baseUrl}/api/v1/catalogo?polo=Tracunha%C3%A9m&polo=Bezerros&tipologia=Barro%2FCer%C3%A2mica`,
      );
      assert.equal(res.status, 200);
      const body = (await res.json()) as ListarCatalogoResultado;

      assert.deepEqual(body.meta.filtros.polos, ['Tracunhaém', 'Bezerros']);
      assert.deepEqual(body.meta.filtros.tipologias, ['Barro/Cerâmica']);
      // Bezerros só tem Xilogravura: a tipologia (AND) exclui; Caruaru fica fora dos polos (OR).
      assert.deepEqual(
        body.dados.map((item) => item.id),
        ['peca-trac-1', 'peca-trac-2'],
      );

      const semTipologia = await fetch(`${baseUrl}/api/v1/catalogo?polo=Tracunha%C3%A9m&polo=Bezerros`);
      const bodySem = (await semTipologia.json()) as ListarCatalogoResultado;
      assert.deepEqual(
        bodySem.dados.map((item) => item.id).sort(),
        ['peca-beze-1', 'peca-trac-1', 'peca-trac-2'],
      );
    });
  });

  it('aceita várias tipologias, soma aliases e remove duplicatas sem diferenciar maiúsculas', async () => {
    const chamadas: BuscarCatalogoFtsInput[] = [];
    const service = new CatalogoService(criarRepositorioFtsFake(chamadas));

    await comServidor(service, async (baseUrl) => {
      const res = await fetch(
        `${baseUrl}/api/v1/catalogo?tipologia=Xilogravura&technique=xilogravura&technique=Barro%2FCer%C3%A2mica&hub=Caruaru&polo=Bezerros`,
      );
      assert.equal(res.status, 200);
      const body = (await res.json()) as ListarCatalogoResultado;
      assert.deepEqual(body.meta.filtros.tipologias, ['Xilogravura', 'Barro/Cerâmica']);
      assert.deepEqual(body.meta.filtros.polos, ['Bezerros', 'Caruaru']);
      assert.deepEqual(
        body.dados.map((item) => item.id).sort(),
        ['peca-beze-1', 'peca-caru-1'],
      );
    });
  });

  it('rejeita listas acima do limite ou valores longos com HTTP 400', async () => {
    const service = new CatalogoService(criarRepositorioFtsFake([]));

    await comServidor(service, async (baseUrl) => {
      const muitos = Array.from({ length: 21 }, (_, i) => `polo=Polo${i}`).join('&');
      const resMuitos = await fetch(`${baseUrl}/api/v1/catalogo?${muitos}`);
      assert.equal(resMuitos.status, 400);

      const resLongo = await fetch(`${baseUrl}/api/v1/catalogo?tipologia=${'x'.repeat(81)}`);
      assert.equal(resLongo.status, 400);
    });
  });
});
