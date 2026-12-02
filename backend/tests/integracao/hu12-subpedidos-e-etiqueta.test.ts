/**
 * Teste de integração real no PostgreSQL para HU-12 / TC05 e TC11:
 * - TC05: desmembra pedido aprovado de 3 ateliês distintos em exatamente 3 subpedidos independentes,
 *   valida `pedidos.subpedidos_gerados = true` e prova imutabilidade via trigger SQL em
 *   `itens_subpedido` e valores históricos de `subpedidos`.
 * - TC11: valida trava HTTP 428 Precondition Required na emissão de etiqueta para subpedido
 *   com peça frágil (`is_fragil = true`), seguida de aceite do guia e emissão 200 OK.
 *
 * Ativado somente com `RUN_DB_INTEGRATION=1`.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { app } from '../../src/app.js';
import { prisma } from '../../src/config/database.js';
import { desmembrarPedidoAprovadoNaTransacao } from '../../src/services/subpedidoDesmembramento.service.js';
import { sessionTokenService } from '../../src/utils/authToken.util.js';

const habilitado = process.env.RUN_DB_INTEGRATION === '1';

describe('HU-12 / TC05 + TC11 — Subpedidos, Imutabilidade SQL e Trava 428 (PostgreSQL real)', { skip: !habilitado }, () => {
  let server: Server;
  let baseUrl = '';

  const usuariosIds: string[] = [];
  const artesaosIds: string[] = [];
  const ateliesIds: string[] = [];
  const pecasIds: string[] = [];
  const reservasGruposIds: string[] = [];
  const pedidosIds: string[] = [];

  async function criarAtelieComPeca(params: {
    polo: string;
    titulo: string;
    preco: string;
    isFragil: boolean;
  }) {
    const sufixo = randomUUID().slice(0, 8);
    const usuario = await prisma.usuario.create({
      data: {
        nome: `Titular ${params.polo} ${sufixo}`,
        email: `hu12-${sufixo}@origem.test`,
        cpfCnpj: `820${Math.floor(10_000_000 + Math.random() * 89_000_000)}`,
        telefoneWhatsapp: '81999990000',
        senhaHash: 'hash-teste',
        papeis: { create: [{ papel: 'COMPRADOR' }, { papel: 'ARTESAO' }] },
      },
    });
    usuariosIds.push(usuario.id);

    const artesao = await prisma.artesao.create({
      data: {
        usuarioId: usuario.id,
        biografiaCultural: `Mestre de ${params.polo}`,
        tipoChavePix: 'EMAIL',
        chavePixCriptografada: 'enc:hu12',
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
        descricao: `Descrição de ${params.titulo}`,
        tipologia: params.isFragil ? 'Barro/Cerâmica' : 'Xilogravura',
        preco: params.preco,
        pesoGramas: 500,
        comprimentoCm: 20,
        larguraCm: 15,
        alturaCm: 20,
        isFragil: params.isFragil,
        quantidadeEstoque: 5,
        status: 'DISPONIVEL',
      },
    });
    pecasIds.push(peca.id);

    return { usuario, atelie, peca };
  }

  before(async () => {
    server = await new Promise((resolve) => {
      const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Endereço HTTP inválido no teste HU-12.');
    }
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (pedidosIds.length > 0) await prisma.pedido.deleteMany({ where: { id: { in: pedidosIds } } });
    if (reservasGruposIds.length > 0) {
      await prisma.reservaGrupo.deleteMany({ where: { id: { in: reservasGruposIds } } });
    }
    if (pecasIds.length > 0) await prisma.peca.deleteMany({ where: { id: { in: pecasIds } } });
    if (ateliesIds.length > 0) await prisma.atelie.deleteMany({ where: { id: { in: ateliesIds } } });
    if (artesaosIds.length > 0) await prisma.artesao.deleteMany({ where: { id: { in: artesaosIds } } });
    if (usuariosIds.length > 0) await prisma.usuario.deleteMany({ where: { id: { in: usuariosIds } } });
  });

  it('TC05 + TC11: gera 3 subpedidos imutáveis e bloqueia etiqueta frágil com HTTP 428 até aceite do guia', async () => {
    const a1 = await criarAtelieComPeca({
      polo: 'Tracunhaém',
      titulo: 'Cerâmica Frágil TC11',
      preco: '200.00',
      isFragil: true,
    });
    const a2 = await criarAtelieComPeca({
      polo: 'Bezerros',
      titulo: 'Xilogravura TC11',
      preco: '100.00',
      isFragil: false,
    });
    const a3 = await criarAtelieComPeca({
      polo: 'Caruaru',
      titulo: 'Estatueta Barro TC05',
      preco: '150.00',
      isFragil: true,
    });

    const comprador = await prisma.usuario.create({
      data: {
        nome: 'Comprador HU12',
        email: `buyer-hu12-${randomUUID().slice(0, 8)}@origem.test`,
        cpfCnpj: `821${Math.floor(10_000_000 + Math.random() * 89_000_000)}`,
        telefoneWhatsapp: '81988880000',
        senhaHash: 'hash-teste',
      },
    });
    usuariosIds.push(comprador.id);

    const grupo = await prisma.reservaGrupo.create({
      data: { usuarioId: comprador.id },
    });
    reservasGruposIds.push(grupo.id);

    const itensSnapshot = [
      {
        pecaId: a1.peca.id,
        titulo: a1.peca.titulo,
        atelieId: a1.atelie.id,
        atelieNome: a1.atelie.nomeComercial,
        poloCultural: 'Tracunhaém',
        quantidade: 1,
        precoUnitario: 200,
        subtotalItem: 200,
        isFragil: true,
      },
      {
        pecaId: a2.peca.id,
        titulo: a2.peca.titulo,
        atelieId: a2.atelie.id,
        atelieNome: a2.atelie.nomeComercial,
        poloCultural: 'Bezerros',
        quantidade: 1,
        precoUnitario: 100,
        subtotalItem: 100,
        isFragil: false,
      },
      {
        pecaId: a3.peca.id,
        titulo: a3.peca.titulo,
        atelieId: a3.atelie.id,
        atelieNome: a3.atelie.nomeComercial,
        poloCultural: 'Caruaru',
        quantidade: 1,
        precoUnitario: 150,
        subtotalItem: 150,
        isFragil: true,
      },
    ];
    const fretesPorOrigem = [
      { atelieId: a1.atelie.id, atelieNome: a1.atelie.nomeComercial, cepOrigem: '55805000', valorBrl: 20, prazoEstimadoDias: 3, pesoTotalGramas: 500, provedor: 'sandbox' },
      { atelieId: a2.atelie.id, atelieNome: a2.atelie.nomeComercial, cepOrigem: '55660000', valorBrl: 15, prazoEstimadoDias: 4, pesoTotalGramas: 500, provedor: 'sandbox' },
      { atelieId: a3.atelie.id, atelieNome: a3.atelie.nomeComercial, cepOrigem: '55002000', valorBrl: 25, prazoEstimadoDias: 5, pesoTotalGramas: 500, provedor: 'sandbox' },
    ];

    const pedido = await prisma.pedido.create({
      data: {
        codigoPedido: `ORG-TC05-${randomUUID().slice(0, 6).toUpperCase()}`,
        usuarioId: comprador.id,
        reservaGrupoId: grupo.id,
        enderecoEntregaSnapshot: {
          nomeDestinatario: 'Comprador HU12',
          cep: '50030230',
          logradouro: 'Rua da Aurora',
          numero: '100',
          bairro: 'Boa Vista',
          cidade: 'Recife',
          uf: 'PE',
        },
        fretesPorOrigem,
        itensSnapshot,
        valorTotalPecas: '450.00',
        valorTotalFrete: '60.00',
        valorTotalPedido: '510.00',
        status: 'APROVADO',
        metodoPagamento: 'PIX',
        idempotencyKey: `idem-hu12-${randomUUID()}`,
        payloadHash: 'a'.repeat(64),
        pagoEm: new Date(),
      },
    });
    pedidosIds.push(pedido.id);

    const resultado = await prisma.$transaction((tx) =>
      desmembrarPedidoAprovadoNaTransacao({
        tx,
        pedidoId: pedido.id,
        itensSnapshot,
        fretesPorOrigem,
        aprovadoEm: new Date(),
      }),
    );
    assert.equal(resultado.quantidadeSubpedidos, 3);
    assert.equal(resultado.recemCriados, true);

    const pedidoAtualizado = await prisma.pedido.findUniqueOrThrow({ where: { id: pedido.id } });
    assert.equal(pedidoAtualizado.subpedidosGerados, true);

    const subpedidos = await prisma.subpedido.findMany({
      where: { pedidoId: pedido.id },
      include: { itens: true },
    });
    assert.equal(subpedidos.length, 3);

    const subFragil = subpedidos.find((s) => s.atelieId === a1.atelie.id)!;
    const itemFragil = subFragil.itens[0]!;

    // Trigger SQL deve bloquear qualquer alteração no preço histórico do item
    await assert.rejects(() =>
      prisma.$executeRaw`
        UPDATE "itens_subpedido" SET "preco_unitario_historico" = 1.00 WHERE "id" = ${itemFragil.id}::uuid
      `,
    );

    // TC11 via HTTP: 428 antes do aceite -> aceite -> 200 na emissão
    const tokenTitular1 = await sessionTokenService.sign({
      userId: a1.usuario.id,
      roles: ['COMPRADOR', 'ARTESAO'],
    });
    const baseAtelie1 = `${baseUrl}/api/v1/atelies/${a1.atelie.id}/subpedidos/${subFragil.id}`;

    const res428 = await fetch(`${baseAtelie1}/etiqueta`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenTitular1}` },
    });
    assert.equal(res428.status, 428);

    const resAceite = await fetch(`${baseAtelie1}/guia-fragil/aceite`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenTitular1}` },
    });
    assert.equal(resAceite.status, 200);

    const res200 = await fetch(`${baseAtelie1}/etiqueta`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenTitular1}` },
    });
    assert.equal(res200.status, 200);
  });
});
