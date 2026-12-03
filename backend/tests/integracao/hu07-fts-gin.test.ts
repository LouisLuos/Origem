/**
 * Teste de integração real no PostgreSQL para HU-07 / TC06:
 * - Valida existência do índice GIN `pecas_busca_tsv_gin_idx` em `pg_indexes`.
 * - Popula peças nos polos Caruaru, Tracunhaém e Bezerros.
 * - Executa GET /api/catalogo?q=maracatu+barro&polo=Tracunhaém validando ranqueamento `ts_rank`
 *   e tempo de execução inferior a 150ms.
 *
 * Ativado somente com `RUN_DB_INTEGRATION=1` (mesma convenção das demais suítes de integração).
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { app } from '../../src/app.js';
import { prisma } from '../../src/config/database.js';
import type { ListarCatalogoResultado } from '../../src/services/catalogo.service.js';

const habilitado = process.env.RUN_DB_INTEGRATION === '1';

describe('HU-07 / TC06 — Busca Textual FTS com Índice GIN e ts_rank (PostgreSQL real)', { skip: !habilitado }, () => {
  let server: Server;
  let baseUrl = '';
  const usuariosIds: string[] = [];
  const artesaosIds: string[] = [];
  const ateliesIds: string[] = [];
  const pecasIds: string[] = [];

  async function criarPoloComPeca(params: {
    polo: string;
    titulo: string;
    descricao: string;
    tipologia: string;
  }) {
    const sufixo = randomUUID().slice(0, 8);
    const usuario = await prisma.usuario.create({
      data: {
        nome: `Mestre ${params.polo} ${sufixo}`,
        email: `fts-${sufixo}@origem.test`,
        cpfCnpj: `910${Math.floor(10_000_000 + Math.random() * 89_000_000)}`,
        telefoneWhatsapp: '81999990000',
        senhaHash: 'hash-teste',
      },
    });
    usuariosIds.push(usuario.id);

    const artesao = await prisma.artesao.create({
      data: {
        usuarioId: usuario.id,
        biografiaCultural: `Tradição de ${params.polo}.`,
        tipoChavePix: 'EMAIL',
        chavePixCriptografada: 'enc:teste',
      },
    });
    artesaosIds.push(artesao.id);

    const atelie = await prisma.atelie.create({
      data: {
        artesaoId: artesao.id,
        nomeComercial: `Ateliê ${params.polo} ${sufixo}`,
        poloCultural: params.polo,
      },
    });
    ateliesIds.push(atelie.id);

    const peca = await prisma.peca.create({
      data: {
        atelieId: atelie.id,
        titulo: params.titulo,
        descricao: params.descricao,
        tipologia: params.tipologia,
        preco: '199.90',
        pesoGramas: 600,
        comprimentoCm: 20,
        larguraCm: 15,
        alturaCm: 25,
        isFragil: true,
        quantidadeEstoque: 3,
        status: 'DISPONIVEL',
      },
    });
    pecasIds.push(peca.id);
    return peca;
  }

  before(async () => {
    server = await new Promise((resolve) => {
      const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Endereço HTTP inválido no teste HU-07.');
    }
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (pecasIds.length > 0) await prisma.peca.deleteMany({ where: { id: { in: pecasIds } } });
    if (ateliesIds.length > 0) await prisma.atelie.deleteMany({ where: { id: { in: ateliesIds } } });
    if (artesaosIds.length > 0) await prisma.artesao.deleteMany({ where: { id: { in: artesaosIds } } });
    if (usuariosIds.length > 0) await prisma.usuario.deleteMany({ where: { id: { in: usuariosIds } } });
  });

  it('confirma índice GIN na tabela pecas, ranqueia via ts_rank para Tracunhaém em menos de 150ms', async () => {
    const indexes = await prisma.$queryRaw<Array<{ indexname: string; indexdef: string }>>`
      SELECT indexname, indexdef
      FROM pg_indexes
      WHERE tablename = 'pecas' AND indexname = 'pecas_busca_tsv_gin_idx'
    `;
    assert.equal(indexes.length, 1);
    assert.match(indexes[0]!.indexdef, /USING gin/i);

    const pecaTop = await criarPoloComPeca({
      polo: 'Tracunhaém',
      titulo: 'Caboclo de Maracatu em Barro',
      descricao: 'Escultura de maracatu rural em barro cozido de Tracunhaém.',
      tipologia: 'Barro/Cerâmica',
    });
    const pecaSecundaria = await criarPoloComPeca({
      polo: 'Tracunhaém',
      titulo: 'Jarra Decorativa Regional',
      descricao: 'Peça moldada em barro inspirada no maracatu da Mata Norte.',
      tipologia: 'Barro/Cerâmica',
    });
    await criarPoloComPeca({
      polo: 'Caruaru',
      titulo: 'Maracatu de Barro de Caruaru',
      descricao: 'Peça de outro polo que não deve entrar no filtro Tracunhaém.',
      tipologia: 'Barro/Cerâmica',
    });
    await criarPoloComPeca({
      polo: 'Bezerros',
      titulo: 'Xilogravura de Papangu',
      descricao: 'Arte gráfica em madeira de Bezerros.',
      tipologia: 'Xilogravura',
    });

    const res = await fetch(`${baseUrl}/api/catalogo?q=maracatu+barro&polo=Tracunha%C3%A9m`);
    assert.equal(res.status, 200);

    const body = (await res.json()) as ListarCatalogoResultado;
    assert.ok(body.meta.tempoExecucaoMs < 150, `Tempo FTS excedeu 150ms: ${body.meta.tempoExecucaoMs}ms`);
    assert.ok(body.dados.length >= 2);
    assert.ok(body.dados.every((item) => item.polo === 'Tracunhaém'));

    const idxTop = body.dados.findIndex((item) => item.id === pecaTop.id);
    const idxSec = body.dados.findIndex((item) => item.id === pecaSecundaria.id);
    assert.ok(idxTop >= 0 && idxSec >= 0);
    assert.ok(idxTop < idxSec, 'Peça com termos no título (peso A) deve ranquear acima da descrição (peso B)');
    assert.ok(body.dados[idxTop]!.rank > body.dados[idxSec]!.rank);

    // Seleção múltipla: OR entre polos, AND com a tipologia, resolvido no PostgreSQL.
    const resMulti = await fetch(
      `${baseUrl}/api/catalogo?polo=Tracunha%C3%A9m&polo=Bezerros&tipologia=Xilogravura&tipologia=Barro%2FCer%C3%A2mica&limit=100`,
    );
    assert.equal(resMulti.status, 200);
    const bodyMulti = (await resMulti.json()) as ListarCatalogoResultado;
    const polosRetornados = new Set(bodyMulti.dados.map((item) => item.polo));
    assert.ok(polosRetornados.has('Tracunhaém'));
    assert.ok(polosRetornados.has('Bezerros'));
    assert.equal(polosRetornados.has('Caruaru'), false);
    assert.deepEqual(bodyMulti.meta.filtros.polos, ['Tracunhaém', 'Bezerros']);
  });
});
