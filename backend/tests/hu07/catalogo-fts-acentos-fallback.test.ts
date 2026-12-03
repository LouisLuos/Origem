import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { describe, it } from 'node:test';
import express from 'express';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import {
  createPrismaCatalogoFtsRepository,
  isMissingFtsColumnError,
  removerAcentos,
  type CatalogoFtsRawRow,
} from '../../src/repositories/catalogoFts.repository.js';
import { createCatalogoRoutes } from '../../src/routes/catalogo.routes.js';
import { CatalogoService, type ListarCatalogoResultado } from '../../src/services/catalogo.service.js';

const LINHAS_BANCO: readonly CatalogoFtsRawRow[] = [
  {
    id: '40000000-0000-4000-8000-000000000101',
    atelie_id: '30000000-0000-4000-8000-000000000101',
    titulo: 'Trio de Forrozeiros em Barro',
    descricao: 'Escultura em cerâmica figurativa moldada à mão no Alto do Moura.',
    tipologia: 'Cerâmica Figurativa',
    preco: '185.00',
    quantidade_estoque: 6,
    is_fragil: true,
    status: 'DISPONIVEL',
    polo_cultural: 'Alto do Moura',
    artesao_id: '20000000-0000-4000-8000-000000000101',
    artesao_nome: 'Mestre Severino',
    rank: 0.92,
    total_count: 1n,
  },
  {
    id: '40000000-0000-4000-8000-000000000102',
    atelie_id: '30000000-0000-4000-8000-000000000101',
    titulo: 'Vaso Decorativo de Cerâmica Pintada',
    descricao: 'Vaso em barro com pigmentos naturais de Pernambuco.',
    tipologia: 'Cerâmica Figurativa',
    preco: '145.00',
    quantidade_estoque: 8,
    is_fragil: true,
    status: 'DISPONIVEL',
    polo_cultural: 'Caruaru',
    artesao_id: '20000000-0000-4000-8000-000000000101',
    artesao_nome: 'Mestre Severino',
    rank: 0.85,
    total_count: 1n,
  },
  {
    id: '40000000-0000-4000-8000-000000000201',
    atelie_id: '30000000-0000-4000-8000-000000000102',
    titulo: 'Xilogravura Festa no Sertão',
    descricao: 'Matriz em madeira entalhada artesanalmente em Bezerros.',
    tipologia: 'Xilogravura',
    preco: '130.00',
    quantidade_estoque: 10,
    is_fragil: false,
    status: 'DISPONIVEL',
    polo_cultural: 'Bezerros',
    artesao_id: '20000000-0000-4000-8000-000000000102',
    artesao_nome: 'Mestra Quitéria',
    rank: 0.78,
    total_count: 1n,
  },
];

function criarExecutorSqlSimulado(opcoes?: { readonly semColunaBuscaTsv?: boolean }) {
  const consultasExecutadas: string[] = [];

  return {
    consultasExecutadas,
    async queryRaw(sqlObj: { sql?: string; strings?: readonly string[]; values?: readonly unknown[] }) {
      const textoSql =
        typeof sqlObj.sql === 'string'
          ? sqlObj.sql
          : Array.isArray(sqlObj.strings)
            ? sqlObj.strings.join('?')
            : '';
      const valores = Array.isArray(sqlObj.values) ? sqlObj.values : [];
      consultasExecutadas.push(textoSql);

      if (opcoes?.semColunaBuscaTsv && textoSql.includes('busca_tsv')) {
        const erroPg = Object.assign(new Error('column p.busca_tsv does not exist'), {
          code: 'P2010',
          meta: { code: '42703', message: 'ERROR: column p.busca_tsv does not exist' },
        });
        throw erroPg;
      }

      // Extrai o termo dobrado sem acento passado para plainto_tsquery na consulta SQL
      const temBuscaTextual = textoSql.includes('plainto_tsquery');
      const stringsValores = valores
        .filter((v): v is string => typeof v === 'string')
        .filter((v) => v !== 'áàâãäéèêëíìîïóòôõöúùûüçñ' && v !== 'aaaaaeeeeiiiiooooouuuucn');

      let filtradas = [...LINHAS_BANCO];

      if (temBuscaTextual) {
        const termoFolded = removerAcentos(stringsValores[stringsValores.length - 1] ?? '').toLowerCase();
        filtradas = filtradas.filter((row) => {
          const corpus = removerAcentos(
            `${row.titulo} ${row.descricao} ${row.tipologia} ${row.polo_cultural}`,
          ).toLowerCase();
          return termoFolded
            .split(/\s+/)
            .filter(Boolean)
            .every((tok) => corpus.includes(tok));
        });
      }

      const total = BigInt(filtradas.length);
      return filtradas.map((row) => ({ ...row, total_count: total }));
    },
  };
}

async function comServidorCatalogo<T>(
  service: CatalogoService,
  executar: (baseUrl: string) => Promise<T>,
): Promise<T> {
  const app = express();
  app.use('/api/v1/catalogo', createCatalogoRoutes({ catalogoService: service }));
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

describe('Busca FTS (HU-07) — Acentuação (ceramica/cerâmica/barro), busca vazia e fallback sem busca_tsv', () => {
  it('identifica corretamente erro PostgreSQL 42703 de coluna busca_tsv ausente', () => {
    assert.equal(isMissingFtsColumnError({ meta: { code: '42703' } }), true);
    assert.equal(isMissingFtsColumnError(new Error('column p.busca_tsv does not exist')), true);
    assert.equal(isMissingFtsColumnError(new Error('connection timeout')), false);
  });

  it('retorna os mesmos resultados para q=ceramica (sem acento) e q=cerâmica (com acento), além de q=barro e busca vazia', async () => {
    const executor = criarExecutorSqlSimulado({ semColunaBuscaTsv: false });
    const repo = createPrismaCatalogoFtsRepository({
      queryRaw: executor.queryRaw,
      findFotos: async () => [],
    });
    const service = new CatalogoService(repo);

    await comServidorCatalogo(service, async (baseUrl) => {
      // 1. ceramica (sem acento)
      const resSemAcento = await fetch(`${baseUrl}/api/v1/catalogo?q=ceramica`);
      assert.equal(resSemAcento.status, 200);
      const bodySemAcento = (await resSemAcento.json()) as ListarCatalogoResultado;
      assert.equal(bodySemAcento.meta.totalItens, 2);
      assert.equal(bodySemAcento.meta.mecanismoBusca, 'postgresql_fts_gin_ts_rank');

      // 2. cerâmica (com acento)
      const resComAcento = await fetch(`${baseUrl}/api/v1/catalogo?q=cer%C3%A2mica`);
      assert.equal(resComAcento.status, 200);
      const bodyComAcento = (await resComAcento.json()) as ListarCatalogoResultado;
      assert.equal(bodyComAcento.meta.totalItens, 2);
      assert.deepEqual(
        bodyComAcento.dados.map((d) => d.id),
        bodySemAcento.dados.map((d) => d.id),
      );

      // 3. barro
      const resBarro = await fetch(`${baseUrl}/api/v1/catalogo?q=barro`);
      assert.equal(resBarro.status, 200);
      const bodyBarro = (await resBarro.json()) as ListarCatalogoResultado;
      assert.equal(bodyBarro.meta.totalItens, 2);

      // 4. busca vazia (retorna acervo completo disponível sem erro)
      const resVazia = await fetch(`${baseUrl}/api/v1/catalogo?q=`);
      assert.equal(resVazia.status, 200);
      const bodyVazia = (await resVazia.json()) as ListarCatalogoResultado;
      assert.equal(bodyVazia.meta.totalItens, 3);
      assert.equal(bodyVazia.meta.filtros.q, null);

      // 5. termo inexistente -> HTTP 200 com lista vazia
      const resNada = await fetch(`${baseUrl}/api/v1/catalogo?q=inexistente12345`);
      assert.equal(resNada.status, 200);
      const bodyNada = (await resNada.json()) as ListarCatalogoResultado;
      assert.equal(bodyNada.meta.totalItens, 0);
      assert.deepEqual(bodyNada.dados, []);
    });
  });

  it('não retorna HTTP 500 quando a coluna busca_tsv não existe e aciona fallback FTS dinâmico seguro', async () => {
    const executor = criarExecutorSqlSimulado({ semColunaBuscaTsv: true });
    const repo = createPrismaCatalogoFtsRepository({
      queryRaw: executor.queryRaw,
      findFotos: async () => [],
    });
    const service = new CatalogoService(repo);

    await comServidorCatalogo(service, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/catalogo?q=ceramica`);
      assert.equal(res.status, 200);
      const body = (await res.json()) as ListarCatalogoResultado;

      assert.equal(body.meta.mecanismoBusca, 'postgresql_fts_dinamico_fallback');
      assert.equal(body.meta.totalItens, 2);
      assert.equal(executor.consultasExecutadas.length, 2);
      assert.ok(executor.consultasExecutadas[0]?.includes('busca_tsv'));
      assert.equal(executor.consultasExecutadas[1]?.includes('busca_tsv'), false);
    });
  });
});
