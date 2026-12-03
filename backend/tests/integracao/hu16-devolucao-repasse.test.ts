/**
 * Teste de integração real no PostgreSQL para HU-16 / TC15 (CDC Art. 49):
 * - Solicitação tempestiva congela o repasse Pix (CONGELADO_POR_ARREPENDIMENTO) na mesma transação
 *   e retira o subpedido da fila de liquidação D+7.
 * - Solicitações concorrentes para o mesmo subpedido: apenas uma é aceita (UPDATE condicional).
 * - Confirmações de retorno concorrentes: apenas uma conclui o estorno; o repasse é cancelado
 *   e `subpedidos.status_repasse` passa a ESTORNADO.
 * - Repasse já liquidado via Pix não é reportado como congelado/cancelado.
 *
 * Ativado somente com `RUN_DB_INTEGRATION=1`.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { prisma } from '../../src/config/database.js';
import {
  LocalCorreiosReversaProvider,
  LocalEstornoGatewayProvider,
} from '../../src/integrations/devolucao.providers.js';
import { prismaDevolucaoRepository } from '../../src/repositories/prismaDevolucao.repository.js';
import { prismaRepassePixRepository } from '../../src/repositories/prismaRepassePix.repository.js';
import { DevolucaoService } from '../../src/services/devolucao.service.js';
import { AppError } from '../../src/utils/AppError.js';

const habilitado = process.env.RUN_DB_INTEGRATION === '1';
const DIA_MS = 24 * 60 * 60 * 1000;

describe('HU-16 / TC15 — Devolução CDC e repasse Pix (PostgreSQL real)', { skip: !habilitado }, () => {
  const usuariosIds: string[] = [];
  const artesaosIds: string[] = [];
  const ateliesIds: string[] = [];
  const reservasGruposIds: string[] = [];
  const pedidosIds: string[] = [];

  let compradorId = '';
  let adminId = '';
  let artesaoId = '';
  let atelieId = '';

  async function criarUsuario(prefixo: string, papeis: Array<'COMPRADOR' | 'ARTESAO' | 'ADMIN'>) {
    const sufixo = randomUUID().slice(0, 8);
    const usuario = await prisma.usuario.create({
      data: {
        nome: `${prefixo} HU16 ${sufixo}`,
        email: `hu16-${prefixo.toLowerCase()}-${sufixo}@origem.test`,
        cpfCnpj: `816${Math.floor(10_000_000 + Math.random() * 89_000_000)}`,
        telefoneWhatsapp: '81977770000',
        senhaHash: 'hash-teste',
        papeis: { create: papeis.map((papel) => ({ papel })) },
      },
    });
    usuariosIds.push(usuario.id);
    return usuario;
  }

  /** Cria pedido + subpedido ENTREGUE (entrega há `diasDesdeEntrega`) + repasse em custódia. */
  async function criarSubpedidoEntregue(params: {
    diasDesdeEntrega: number;
    statusRepasse?: 'RETIDO_EM_CUSTODIA' | 'LIQUIDADO_PIX';
  }) {
    const grupo = await prisma.reservaGrupo.create({
      data: {
        usuarioId: compradorId,
        idempotencyKey: `reserva-hu16-${randomUUID()}`,
        payloadHash: 'c'.repeat(64),
      },
    });
    reservasGruposIds.push(grupo.id);

    const pedido = await prisma.pedido.create({
      data: {
        codigoPedido: `ORG-TC15-${randomUUID().slice(0, 6).toUpperCase()}`,
        usuarioId: compradorId,
        reservaGrupoId: grupo.id,
        enderecoEntregaSnapshot: {
          nomeDestinatario: 'Comprador HU16',
          cep: '50030230',
          logradouro: 'Rua da Aurora',
          numero: '100',
          bairro: 'Boa Vista',
          cidade: 'Recife',
          uf: 'PE',
        },
        fretesPorOrigem: [],
        itensSnapshot: [],
        valorTotalPecas: '200.00',
        valorTotalFrete: '20.00',
        valorTotalPedido: '220.00',
        status: 'APROVADO',
        metodoPagamento: 'PIX',
        idempotencyKey: `idem-hu16-${randomUUID()}`,
        payloadHash: 'b'.repeat(64),
        pagoEm: new Date(),
      },
    });
    pedidosIds.push(pedido.id);

    const dataEntrega = new Date(Date.now() - params.diasDesdeEntrega * DIA_MS);
    const subpedido = await prisma.subpedido.create({
      data: {
        pedidoId: pedido.id,
        atelieId,
        valorPecasSubpedido: '200.00',
        valorFreteSubpedido: '20.00',
        valorTotalSubpedido: '220.00',
        statusLogistico: 'ENTREGUE',
        dataLimitePostagem: new Date(dataEntrega.getTime() - 5 * DIA_MS),
        dataEntrega,
      },
    });

    const liquidado = params.statusRepasse === 'LIQUIDADO_PIX';
    await prisma.repassePix.create({
      data: {
        subpedidoId: subpedido.id,
        atelieId,
        artesaoId,
        valorBrutoPecas: '200.00',
        taxaComissaoPercentual: '12.00',
        valorComissaoPlataforma: '24.00',
        valorLiquidoArtesao: '176.00',
        tipoChavePixSnapshot: 'EMAIL',
        chavePixCriptografadaSnapshot: 'enc:hu16',
        status: params.statusRepasse ?? 'RETIDO_EM_CUSTODIA',
        dataEntregaConfirmada: dataEntrega,
        dataPrevisaoLiberacao: new Date(dataEntrega.getTime() + 7 * DIA_MS),
        idempotencyKey: `repasse-hu16-${randomUUID()}`,
        ...(liquidado
          ? { liquidadoEm: new Date(), codigoEndToEndBacen: `E2E${randomUUID().replace(/-/g, '').slice(0, 28)}` }
          : {}),
      },
    });

    return subpedido.id;
  }

  function novoServico() {
    return new DevolucaoService({
      repository: prismaDevolucaoRepository,
      logisticaReversaProvider: new LocalCorreiosReversaProvider(),
      estornoGatewayProvider: new LocalEstornoGatewayProvider(),
    });
  }

  function codigoErro(resultado: PromiseSettledResult<unknown>): string | undefined {
    if (resultado.status !== 'rejected') return undefined;
    return resultado.reason instanceof AppError ? resultado.reason.code : String(resultado.reason);
  }

  before(async () => {
    const titular = await criarUsuario('Artesao', ['ARTESAO']);
    const artesao = await prisma.artesao.create({
      data: {
        usuarioId: titular.id,
        biografiaCultural: 'Mestre ceramista HU-16',
        tipoChavePix: 'EMAIL',
        chavePixCriptografada: 'enc:hu16',
      },
    });
    artesaosIds.push(artesao.id);
    artesaoId = artesao.id;

    const atelie = await prisma.atelie.create({
      data: {
        artesaoId: artesao.id,
        nomeComercial: `Ateliê HU16 ${randomUUID().slice(0, 6)}`,
        poloCultural: 'Tracunhaém',
      },
    });
    ateliesIds.push(atelie.id);
    atelieId = atelie.id;

    compradorId = (await criarUsuario('Comprador', ['COMPRADOR'])).id;
    adminId = (await criarUsuario('Admin', ['ADMIN'])).id;
  });

  after(async () => {
    if (pedidosIds.length > 0) await prisma.pedido.deleteMany({ where: { id: { in: pedidosIds } } });
    if (reservasGruposIds.length > 0) {
      await prisma.reservaGrupo.deleteMany({ where: { id: { in: reservasGruposIds } } });
    }
    if (ateliesIds.length > 0) {
      await prisma.repassePix.deleteMany({ where: { atelieId: { in: ateliesIds } } });
      await prisma.atelie.deleteMany({ where: { id: { in: ateliesIds } } });
    }
    if (artesaosIds.length > 0) await prisma.artesao.deleteMany({ where: { id: { in: artesaosIds } } });
    if (usuariosIds.length > 0) await prisma.usuario.deleteMany({ where: { id: { in: usuariosIds } } });
  });

  it('Cenário 1: congela o repasse na mesma transação e retira o subpedido da liquidação D+7', async () => {
    const subpedidoId = await criarSubpedidoEntregue({ diasDesdeEntrega: 5 });
    const servico = novoServico();

    const resumo = await servico.solicitarDevolucaoPorArrependimento({
      subpedidoId,
      usuarioId: compradorId,
      observacao: null,
    });
    assert.equal(resumo.devolucao?.status, 'SOLICITADA_AGUARDANDO_POSTAGEM');
    assert.equal(resumo.devolucao?.repasseArtesaoCongelado, true);
    assert.match(resumo.devolucao?.codigoPostagemReversa ?? '', /^COR-REV-/);

    const repasse = await prisma.repassePix.findUniqueOrThrow({ where: { subpedidoId } });
    assert.equal(repasse.status, 'CONGELADO_POR_ARREPENDIMENTO');
    assert.equal(repasse.motivoCongelamento, 'DEVOLUCAO_CDC_ARREPENDIMENTO');

    const elegiveis = await prismaRepassePixRepository.listarRepassesElegiveisLiquidacao(
      new Date(Date.now() + 30 * DIA_MS),
    );
    assert.equal(elegiveis.some((r) => r.subpedidoId === subpedidoId), false);
  });

  it('aceita apenas uma de duas solicitações concorrentes para o mesmo subpedido', async () => {
    const subpedidoId = await criarSubpedidoEntregue({ diasDesdeEntrega: 3 });
    const comando = { subpedidoId, usuarioId: compradorId, observacao: null };

    const resultados = await Promise.allSettled([
      novoServico().solicitarDevolucaoPorArrependimento(comando),
      novoServico().solicitarDevolucaoPorArrependimento(comando),
    ]);

    const sucessos = resultados.filter((r) => r.status === 'fulfilled');
    assert.equal(sucessos.length, 1);
    const falha = resultados.find((r) => r.status === 'rejected');
    assert.ok(falha);
    assert.ok(
      ['DEVOLUCAO_CONFLITO_CONCORRENTE', 'DEVOLUCAO_JA_SOLICITADA'].includes(codigoErro(falha) ?? ''),
      `código inesperado: ${codigoErro(falha)}`,
    );

    const vencedor = (sucessos[0] as PromiseFulfilledResult<Awaited<ReturnType<DevolucaoService['solicitarDevolucaoPorArrependimento']>>>).value;
    const persistido = await prisma.subpedido.findUniqueOrThrow({ where: { id: subpedidoId } });
    assert.equal(persistido.codigoPostagemReversa, vencedor.devolucao?.codigoPostagemReversa);
  });

  it('Cenário 3: conclui o estorno uma única vez sob confirmações concorrentes e cancela o repasse', async () => {
    const subpedidoId = await criarSubpedidoEntregue({ diasDesdeEntrega: 2 });
    await novoServico().solicitarDevolucaoPorArrependimento({
      subpedidoId,
      usuarioId: compradorId,
      observacao: null,
    });

    const comando = {
      subpedidoId,
      usuarioId: adminId,
      codigoRastreioReverso: 'BR123456789PE',
      pacoteIntegro: true,
    };
    const resultados = await Promise.allSettled([
      novoServico().confirmarRetornoFisicoEEstornar(comando),
      novoServico().confirmarRetornoFisicoEEstornar(comando),
    ]);

    assert.equal(resultados.filter((r) => r.status === 'fulfilled').length, 1);
    const falha = resultados.find((r) => r.status === 'rejected');
    assert.ok(falha);
    assert.equal(codigoErro(falha), 'DEVOLUCAO_JA_ESTORNADA');

    const subpedido = await prisma.subpedido.findUniqueOrThrow({ where: { id: subpedidoId } });
    assert.equal(subpedido.devolucaoStatus, 'CONCLUIDA_ESTORNADA');
    assert.equal(subpedido.statusRepasse, 'ESTORNADO');
    assert.equal(subpedido.devolucaoRepasseCancelado, true);
    assert.equal(Number(subpedido.valorEstornoDevolucao), 220);

    const repasse = await prisma.repassePix.findUniqueOrThrow({ where: { subpedidoId } });
    assert.equal(repasse.status, 'CANCELADO');
  });

  it('não reporta como congelado/cancelado um repasse já liquidado via Pix', async () => {
    const subpedidoId = await criarSubpedidoEntregue({
      diasDesdeEntrega: 6,
      statusRepasse: 'LIQUIDADO_PIX',
    });

    const resumo = await novoServico().solicitarDevolucaoPorArrependimento({
      subpedidoId,
      usuarioId: compradorId,
      observacao: null,
    });
    assert.equal(resumo.devolucao?.repasseArtesaoCongelado, false);

    const estornado = await novoServico().confirmarRetornoFisicoEEstornar({
      subpedidoId,
      usuarioId: adminId,
      codigoRastreioReverso: 'BR987654321PE',
      pacoteIntegro: true,
    });
    assert.equal(estornado.devolucao?.repasseArtesaoCancelado, false);

    const repasse = await prisma.repassePix.findUniqueOrThrow({ where: { subpedidoId } });
    assert.equal(repasse.status, 'LIQUIDADO_PIX');
  });
});
