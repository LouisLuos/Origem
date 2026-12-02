import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import {
  DISPUTA_ERROR_CODES,
  MENSAGEM_PRAZO_48H_EXPIRADO,
  type ArbitrarDisputaRepoInput,
  type CriarDisputaRepoInput,
  type DisputaPersistida,
  type DisputaRepository,
  type StatusDisputaDominio,
  type SubpedidoParaDisputa,
} from '../../src/repositories/contracts/disputas.contracts.js';
import { createDisputaService } from '../../src/services/disputa.service.js';
import { AppError } from '../../src/utils/AppError.js';

const COMPRADOR_ID = '11111111-1111-4111-8111-111111111111';
const OUTRO_COMPRADOR_ID = '22222222-2222-4222-8222-222222222222';
const ADMIN_ID = '99999999-9999-4999-8999-999999999999';
const SUBPEDIDO_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const FOTOS_VALIDAS = [
  {
    tipo: 'EMBALAGEM_EXTERNA' as const,
    url: 'https://cdn.origem.local/sinistros/caixa-externa.jpg',
    descricao: 'Caixa amassada no canto superior',
  },
  {
    tipo: 'ETIQUETA' as const,
    url: 'https://cdn.origem.local/sinistros/etiqueta-envio.jpg',
    descricao: 'Etiqueta dos Correios legível',
  },
  {
    tipo: 'PECA_DANIFICADA' as const,
    url: 'https://cdn.origem.local/sinistros/escultura-quebrada.jpg',
    descricao: 'Peça de cerâmica com fratura na base',
  },
];

function createInMemoryDisputaRepository(initialSubpedido: SubpedidoParaDisputa) {
  const subpedidos = new Map<string, SubpedidoParaDisputa>([
    [initialSubpedido.id, { ...initialSubpedido }],
  ]);
  const disputas = new Map<string, DisputaPersistida>();
  const admins = new Set<string>([ADMIN_ID]);

  const repository: DisputaRepository = {
    async buscarSubpedidoPorId(id) {
      return subpedidos.get(id) ?? null;
    },
    async listarSubpedidosDoComprador(compradorId) {
      return [...subpedidos.values()].filter((s) => s.compradorId === compradorId);
    },
    async criarDisputaECongelarRepasse(input: CriarDisputaRepoInput) {
      const sub = subpedidos.get(input.subpedidoId)!;
      const updatedSub: SubpedidoParaDisputa = {
        ...sub,
        statusLogistico: 'EM_DISPUTA',
        statusRepasse: 'CONGELADO_POR_DISPUTA',
        possuiDisputa: true,
      };
      subpedidos.set(sub.id, updatedSub);

      const disputa: DisputaPersistida = {
        id: crypto.randomUUID(),
        subpedidoId: sub.id,
        codigoPedido: sub.codigoPedido,
        nomeAtelie: sub.nomeAtelie,
        valorTotalSubpedido: sub.valorTotalSubpedido,
        statusLogisticoSubpedido: updatedSub.statusLogistico,
        statusRepasseSubpedido: updatedSub.statusRepasse,
        compradorId: input.compradorId,
        compradorNome: 'Comprador Teste',
        motivo: input.motivo,
        descricao: input.descricao,
        fotosEvidencia: input.fotosEvidencia,
        status: 'ABERTA',
        prazoLimiteHoras: 48,
        abertaEm: input.abertaEm,
        dataEntregaSubpedido: sub.dataEntrega,
        laudoAdministrativo: null,
        embalagemAdequada: null,
        danoTransportadora: null,
        arbitradaPorUsuarioId: null,
        arbitradaEm: null,
        valorReembolsoComprador: null,
        statusReembolsoGateway: null,
        referenciaEstornoGateway: null,
        cobertoPorSeguroCarga: false,
      };
      disputas.set(disputa.id, disputa);
      return disputa;
    },
    async buscarDisputaPorId(id) {
      return disputas.get(id) ?? null;
    },
    async listarDisputasDoComprador(compradorId) {
      return [...disputas.values()].filter((d) => d.compradorId === compradorId);
    },
    async listarTodasDisputas(status?: StatusDisputaDominio) {
      const all = [...disputas.values()];
      return status ? all.filter((d) => d.status === status) : all;
    },
    async concluirArbitragem(input: ArbitrarDisputaRepoInput) {
      const sub = subpedidos.get(input.subpedidoId)!;
      subpedidos.set(sub.id, {
        ...sub,
        statusRepasse: input.statusRepasseSubpedido,
        statusLogistico: input.statusLogisticoSubpedido,
      });

      const current = disputas.get(input.disputaId)!;
      const updated: DisputaPersistida = {
        ...current,
        status: input.statusDisputa,
        statusRepasseSubpedido: input.statusRepasseSubpedido,
        statusLogisticoSubpedido: input.statusLogisticoSubpedido,
        laudoAdministrativo: input.laudoAdministrativo,
        embalagemAdequada: input.embalagemAdequada,
        danoTransportadora: input.danoTransportadora,
        arbitradaPorUsuarioId: input.administradorId,
        arbitradaEm: input.arbitradaEm,
        valorReembolsoComprador: input.valorReembolsoComprador,
        statusReembolsoGateway: input.statusReembolsoGateway,
        referenciaEstornoGateway: input.referenciaEstornoGateway,
        cobertoPorSeguroCarga: input.cobertoPorSeguroCarga,
      };
      disputas.set(updated.id, updated);
      return updated;
    },
    async usuarioEhAdministrador(userId) {
      return admins.has(userId);
    },
  };

  return { repository, subpedidos, disputas };
}

function makeSubpedido(overrides?: Partial<SubpedidoParaDisputa>): SubpedidoParaDisputa {
  return {
    id: SUBPEDIDO_ID,
    pedidoId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    codigoPedido: 'ORI-2026-0001',
    compradorId: COMPRADOR_ID,
    atelieId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    nomeAtelie: 'Ateliê Mestre Vitalino',
    valorPecasSubpedido: 260,
    valorFreteSubpedido: 35,
    valorTotalSubpedido: 295,
    statusLogistico: 'ENTREGUE',
    statusRepasse: 'RETIDO_EM_CUSTODIA',
    dataEntrega: new Date('2026-12-01T10:00:00.000Z'),
    possuiDisputa: false,
    ...overrides,
  };
}

describe('HU-15 (TC14) · Serviço de Registro de Avaria em até 48h e Arbitragem de Sinistro', () => {
  it('Cenário 1 (BDD): abre sinistro dentro de 48h, muda subpedido para EM_DISPUTA e congela repasse Pix', async () => {
    const { repository, subpedidos } = createInMemoryDisputaRepository(makeSubpedido());
    const service = createDisputaService({
      repository,
      now: () => new Date('2026-12-02T20:00:00.000Z'), // 34h após entrega
    });

    const disputa = await service.abrirDisputaAvaria(COMPRADOR_ID, {
      subpedidoId: SUBPEDIDO_ID,
      motivo: 'Cerâmica quebrada durante transporte',
      descricao: 'A caixa chegou amassada na lateral e a escultura de barro veio partida ao meio.',
      fotosEvidencia: FOTOS_VALIDAS,
    });

    assert.equal(disputa.status, 'ABERTA');
    assert.equal(disputa.statusLogisticoSubpedido, 'EM_DISPUTA');
    assert.equal(disputa.statusRepasseSubpedido, 'CONGELADO_POR_DISPUTA');
    assert.equal(subpedidos.get(SUBPEDIDO_ID)?.statusLogistico, 'EM_DISPUTA');
    assert.equal(subpedidos.get(SUBPEDIDO_ID)?.statusRepasse, 'CONGELADO_POR_DISPUTA');
    assert.equal(disputa.fotosEvidencia.length, 3);
  });

  it('Cenário 2 (BDD): bloqueia abertura após 48h corridas com a mensagem normativa exata', async () => {
    const { repository } = createInMemoryDisputaRepository(makeSubpedido());
    const service = createDisputaService({
      repository,
      now: () => new Date('2026-12-03T10:00:01.000Z'), // 48h e 1 segundo após entrega
    });

    await assert.rejects(
      () =>
        service.abrirDisputaAvaria(COMPRADOR_ID, {
          subpedidoId: SUBPEDIDO_ID,
          motivo: 'Avaria física na entrega',
          descricao: 'A peça apresentou trinca ao abrir a embalagem após o prazo.',
          fotosEvidencia: FOTOS_VALIDAS,
        }),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 422);
        assert.equal(err.message, MENSAGEM_PRAZO_48H_EXPIRADO);
        assert.equal(err.code, DISPUTA_ERROR_CODES.PRAZO_48H_EXPIRADO);
        return true;
      },
    );
  });

  it('Cenário 3 (BDD): arbitragem favorável concede reembolso 100% ao comprador e descongela repasse ao artesão', async () => {
    const { repository, subpedidos } = createInMemoryDisputaRepository(makeSubpedido());
    const service = createDisputaService({
      repository,
      now: () => new Date('2026-12-02T10:00:00.000Z'),
    });

    const disputa = await service.abrirDisputaAvaria(COMPRADOR_ID, {
      subpedidoId: SUBPEDIDO_ID,
      motivo: 'Peça frágil avariada no frete',
      descricao: 'Embalagem externa perfurada por impacto durante o transporte rodoviário.',
      fotosEvidencia: FOTOS_VALIDAS,
    });

    const resolvida = await service.arbitrarDisputa(ADMIN_ID, disputa.id, {
      decisao: 'FAVORAVEL_SEGURO',
      embalagemAdequada: true,
      danoTransportadora: true,
      laudoAdministrativo:
        'Laudo pericial confirma embalagem tripla adequada pelo artesão e avaria causada por impacto na transportadora. Acionado seguro de carga.',
    });

    assert.equal(resolvida.status, 'RESOLVIDA_SEGURO_FAVORAVEL');
    assert.equal(resolvida.valorReembolsoComprador, 295); // 100% do subpedido
    assert.equal(resolvida.statusReembolsoGateway, 'ESTORNO_INTEGRAL_CONCLUIDO');
    assert.equal(resolvida.cobertoPorSeguroCarga, true);
    assert.ok(resolvida.referenciaEstornoGateway?.startsWith('EST-SEG-'));
    assert.equal(resolvida.statusRepasseSubpedido, 'LIBERADO_POS_SEGURO');
    assert.equal(subpedidos.get(SUBPEDIDO_ID)?.statusRepasse, 'LIBERADO_POS_SEGURO');
  });

  it('rejeita abertura sem as 3 fotos obrigatórias (embalagem externa, etiqueta e peça danificada)', async () => {
    const { repository } = createInMemoryDisputaRepository(makeSubpedido());
    const service = createDisputaService({
      repository,
      now: () => new Date('2026-12-02T10:00:00.000Z'),
    });

    await assert.rejects(
      () =>
        service.abrirDisputaAvaria(COMPRADOR_ID, {
          subpedidoId: SUBPEDIDO_ID,
          motivo: 'Avaria física',
          descricao: 'Faltando a foto da etiqueta de envio na evidência.',
          fotosEvidencia: [FOTOS_VALIDAS[0], FOTOS_VALIDAS[2], FOTOS_VALIDAS[2]],
        }),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 400);
        assert.equal(err.code, DISPUTA_ERROR_CODES.FOTOS_OBRIGATORIAS_INCOMPLETAS);
        return true;
      },
    );
  });

  it('bloqueia comprador que não é dono do subpedido (403) e não-administrador na arbitragem (403)', async () => {
    const { repository } = createInMemoryDisputaRepository(makeSubpedido());
    const service = createDisputaService({
      repository,
      now: () => new Date('2026-12-02T10:00:00.000Z'),
    });

    await assert.rejects(
      () =>
        service.abrirDisputaAvaria(OUTRO_COMPRADOR_ID, {
          subpedidoId: SUBPEDIDO_ID,
          motivo: 'Tentativa indevida',
          descricao: 'Outro usuário tentando abrir disputa de terceiro.',
          fotosEvidencia: FOTOS_VALIDAS,
        }),
      (err: unknown) => err instanceof AppError && err.statusCode === 403,
    );

    const disputa = await service.abrirDisputaAvaria(COMPRADOR_ID, {
      subpedidoId: SUBPEDIDO_ID,
      motivo: 'Avaria confirmada',
      descricao: 'A peça chegou danificada dentro da embalagem dupla.',
      fotosEvidencia: FOTOS_VALIDAS,
    });

    await assert.rejects(
      () =>
        service.arbitrarDisputa(COMPRADOR_ID, disputa.id, {
          decisao: 'FAVORAVEL_SEGURO',
          embalagemAdequada: true,
          danoTransportadora: true,
          laudoAdministrativo: 'Comprador tentando auto-arbitrar o próprio sinistro.',
        }),
      (err: unknown) => err instanceof AppError && err.statusCode === 403,
    );
  });

  it('impede duplicidade de disputa no mesmo subpedido (409) e re-arbitragem de disputa encerrada (409)', async () => {
    const { repository } = createInMemoryDisputaRepository(makeSubpedido());
    const service = createDisputaService({
      repository,
      now: () => new Date('2026-12-02T10:00:00.000Z'),
    });

    const disputa = await service.abrirDisputaAvaria(COMPRADOR_ID, {
      subpedidoId: SUBPEDIDO_ID,
      motivo: 'Avaria em transporte',
      descricao: 'Peça de cerâmica chegou quebrada com embalagem amassada.',
      fotosEvidencia: FOTOS_VALIDAS,
    });

    await assert.rejects(
      () =>
        service.abrirDisputaAvaria(COMPRADOR_ID, {
          subpedidoId: SUBPEDIDO_ID,
          motivo: 'Segunda tentativa',
          descricao: 'Tentativa de abrir segunda disputa no mesmo subpedido.',
          fotosEvidencia: FOTOS_VALIDAS,
        }),
      (err: unknown) => err instanceof AppError && err.statusCode === 409,
    );

    await service.arbitrarDisputa(ADMIN_ID, disputa.id, {
      decisao: 'REJEITADA',
      embalagemAdequada: true,
      danoTransportadora: false,
      laudoAdministrativo: 'Fotos não demonstram avaria ocorrida durante o transporte contratado.',
    });

    await assert.rejects(
      () =>
        service.arbitrarDisputa(ADMIN_ID, disputa.id, {
          decisao: 'FAVORAVEL_SEGURO',
          embalagemAdequada: true,
          danoTransportadora: true,
          laudoAdministrativo: 'Tentativa de reabrir disputa já encerrada pela administração.',
        }),
      (err: unknown) => err instanceof AppError && err.statusCode === 409,
    );
  });
});
