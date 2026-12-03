import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { describe, it } from 'node:test';
import express from 'express';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import {
  isMissingBuscaTsvColumnError,
  type CatalogoFtsRepository,
  type ItemCatalogoFts,
} from '../../src/repositories/catalogoFts.repository.js';
import { createCatalogoRoutes } from '../../src/routes/catalogo.routes.js';
import { CatalogoService, type ListarCatalogoResultado } from '../../src/services/catalogo.service.js';

const PECAS_FTS: readonly ItemCatalogoFts[] = [
  {
    id: '40000000-0000-4000-8000-000000000001',
    title: 'Trio de Forrozeiros em Barro',
    artisan: 'Mestre José',
    artisanId: 'art-1',
    hub: 'Caruaru',
    polo: 'Caruaru',
    technique: 'Barro/Cerâmica',
    tipologia: 'Barro/Cerâmica',
    price: 185,
    stock: 6,
    isFragil: true,
    active: true,
    imageUrl: '',
    imageAlt: 'Trio',
    description: 'Cerâmica figurativa em barro cozido de Caruaru.',
    rank: 0.92,
  },
];

async function montarServidorCatalogo(repo: CatalogoFtsRepository) {
  const app = express();
  app.use('/api/v1/catalogo', createCatalogoRoutes({ catalogoService: new CatalogoService(repo) }));
  app.use(errorHandler);
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Porta inválida.');
  return {
    baseUrl: `http://127.0.0.1:${addr.port}/api/v1/catalogo`,
    fechar: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe('Busca textual FTS resiliente (GET /api/v1/catalogo)', () => {
  it('identifica erro PostgreSQL 42703 / P2010 de coluna busca_tsv ausente sem falso positivo', () => {
    assert.equal(
      isMissingBuscaTsvColumnError({
        code: 'P2010',
        meta: { code: '42703', message: 'ERROR: column p.busca_tsv does not exist' },
      }),
      true,
    );
    assert.equal(
      isMissingBuscaTsvColumnError({ code: 'P1001', message: 'Connection refused' }),
      false,
    );
  });

  it('atende busca por texto, busca sem resultados e busca sem parâmetro preservando mecanismo FTS', async () => {
    const repo: CatalogoFtsRepository = {
      async buscar(input) {
        if (!input.q) {
          return { itens: PECAS_FTS, totalItens: 1, mecanismoBusca: 'postgresql_fts_gin_ts_rank' };
        }
        if (input.q.toLowerCase().includes('barro')) {
          return {
            itens: PECAS_FTS,
            totalItens: 1,
            mecanismoBusca: 'postgresql_fts_dinamico_fallback',
          };
        }
        return { itens: [], totalItens: 0, mecanismoBusca: 'postgresql_fts_gin_ts_rank' };
      },
    };

    const srv = await montarServidorCatalogo(repo);
    try {
      // 1. Sem parâmetro
      const semParam = await fetch(srv.baseUrl);
      assert.equal(semParam.status, 200);
      const bodySemParam = (await semParam.json()) as ListarCatalogoResultado;
      assert.equal(bodySemParam.dados.length, 1);
      assert.equal(bodySemParam.meta.filtros.q, null);

      // 2. Com texto encontrado (inclusive via fallback dinâmico transparente)
      const comTexto = await fetch(`${srv.baseUrl}?q=barro`);
      assert.equal(comTexto.status, 200);
      const bodyTexto = (await comTexto.json()) as ListarCatalogoResultado;
      assert.equal(bodyTexto.dados.length, 1);
      assert.equal(bodyTexto.meta.mecanismoBusca, 'postgresql_fts_dinamico_fallback');

      // 3. Sem resultados
      const vazio = await fetch(`${srv.baseUrl}?q=termoinexistente999`);
      assert.equal(vazio.status, 200);
      const bodyVazio = (await vazio.json()) as ListarCatalogoResultado;
      assert.deepEqual(bodyVazio.dados, []);
      assert.equal(bodyVazio.meta.totalItens, 0);
    } finally {
      await srv.fechar();
    }
  });

  it('retorna erro controlado HTTP 503 (BUSCA_FTS_INDISPONIVEL) em falha do banco sem fabricar dados falsos', async () => {
    const repoFalhando: CatalogoFtsRepository = {
      async buscar() {
        throw new Error('database connection terminated unexpectedly');
      },
    };

    const srv = await montarServidorCatalogo(repoFalhando);
    try {
      const res = await fetch(`${srv.baseUrl}?q=barro`);
      assert.equal(res.status, 503);
      const body = (await res.json()) as { erro?: string; codigo?: string };
      assert.equal(body.codigo, 'BUSCA_FTS_INDISPONIVEL');
      assert.match(body.erro ?? '', /indisponível/i);
    } finally {
      await srv.fechar();
    }
  });
});
