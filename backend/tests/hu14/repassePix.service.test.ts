import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import {
  type CriarRepasseCustodiaRepoInput,
  type PixTransferenciaInput,
  type PixTransferenciaProvider,
  type RepassePixPersistido,
  type RepassePixRepository,
  type SubpedidoParaRepasse,
} from '../../src/repositories/contracts/repassesPix.contracts.js';
import {
  calcularPrevisaoLiberacaoD7,
  createRepassePixService,
  gerarCodigoEndToEndBacen,
} from '../../src/services/repassePix.service.js';
import { iniciarJobDiarioLiquidacaoPix } from '../../src/jobs/liquidacaoRepassesPix.job.js';

const SUBPEDIDO_1 = '11111111-1111-4111-8111-111111111111';
const SUBPEDIDO_2 = '22222222-2222-4222-8222-222222222222';
const ATELIE_ID = '33333333-3333-4333-8333-333333333333';
const ARTESAO_ID = '44444444-4444-4444-8444-444444444444';
const ADMIN_ID = '99999999-9999-4999-8999-999999999999';

function createInMemoryRepasseRepo(initialSubs: SubpedidoParaRepasse[]) {
  const subpedidos = new Map<string, SubpedidoParaRepasse>(initialSubs.map((s) => [s.id, { ...s }]));
  const repassesPorSubpedido = new Map<string, RepassePixPersistido>();
  const repassesPorId = new Map<string, RepassePixPersistido>();

  const repository: RepassePixRepository = {
    async buscarSubpedidoComArtesao(subpedidoId) {
      return subpedidos.get(subpedidoId) ?? null;
    },
    async buscarRepassePorSubpedido(subpedidoId) {
      return repassesPorSubpedido.get(subpedidoId) ?? null;
    },
    async criarRepasseEmCustodia(input: CriarRepasseCustodiaRepoInput) {
      const sub = subpedidos.get(input.subpedidoId)!;
      const repasse: RepassePixPersistido = {
        id: crypto.randomUUID(),
        subpedidoId: input.subpedidoId,
        codigoPedido: sub.codigoPedido,
        atelieId: input.atelieId,
        artesaoId: input.artesaoId,
        valorBrutoPecas: input.valorBrutoPecas,
        taxaComissaoPercentual: input.taxaComissaoPercentual,
        valorComissaoPlataforma: input.valorComissaoPlataforma,
        valorLiquidoArtesao: input.valorLiquidoArtesao,
        tipoChavePixSnapshot: input.tipoChavePixSnapshot,
        chavePixCriptografadaSnapshot: input.chavePixCriptografadaSnapshot,
        status: 'RETIDO_EM_CUSTODIA',
        statusLogisticoSubpedido: sub.statusLogistico,
        dataEntregaConfirmada: null,
        dataPrevisaoLiberacao: null,
        idempotencyKey: input.idempotencyKey,
        codigoEndToEndBacen: null,
        liquidadoEm: null,
        motivoCongelamento: null,
        congeladoEm: null,
        criadoEm: new Date('2026-12-01T10:00:00.000Z'),
      };
      repassesPorSubpedido.set(repasse.subpedidoId, repasse);
      repassesPorId.set(repasse.id, repasse);
      return repasse;
    },
    async registrarEntregaEPrevisaoD7(subpedidoId, dataEntrega, dataPrevisaoLiberacao) {
      const sub = subpedidos.get(subpedidoId)!;
      subpedidos.set(subpedidoId, { ...sub, statusLogistico: 'ENTREGUE', dataEntrega });
      const current = repassesPorSubpedido.get(subpedidoId)!;
      const updated: RepassePixPersistido = {
        ...current,
        statusLogisticoSubpedido: 'ENTREGUE',
        dataEntregaConfirmada: dataEntrega,
        dataPrevisaoLiberacao,
      };
      repassesPorSubpedido.set(subpedidoId, updated);
      repassesPorId.set(updated.id, updated);
      return updated;
    },
    async congelarRepassePorDisputa(subpedidoId, motivo, congeladoEm) {
      const current = repassesPorSubpedido.get(subpedidoId)!;
      const updated: RepassePixPersistido = {
        ...current,
        status: 'CONGELADO_POR_DISPUTA',
        motivoCongelamento: motivo,
        congeladoEm,
      };
      repassesPorSubpedido.set(subpedidoId, updated);
      repassesPorId.set(updated.id, updated);
      return updated;
    },
    async listarRepassesElegiveisLiquidacao(referencia) {
      return [...repassesPorId.values()].filter(
        (r) =>
          r.status === 'RETIDO_EM_CUSTODIA' &&
          r.statusLogisticoSubpedido === 'ENTREGUE' &&
          r.dataPrevisaoLiberacao !== null &&
          r.dataPrevisaoLiberacao.getTime() <= referencia.getTime(),
      );
    },
    async marcarLiquidadoPix(repasseId, codigoEndToEndBacen, liquidadoEm) {
      const current = repassesPorId.get(repasseId)!;
      const updated: RepassePixPersistido = {
        ...current,
        status: 'LIQUIDADO_PIX',
        codigoEndToEndBacen,
        liquidadoEm,
      };
      repassesPorSubpedido.set(updated.subpedidoId, updated);
      repassesPorId.set(updated.id, updated);
      return updated;
    },
    async listarRepassesDoAtelie(atelieId) {
      return [...repassesPorId.values()].filter((r) => r.atelieId === atelieId);
    },
    async usuarioEhAdministrador(usuarioId) {
      return usuarioId === ADMIN_ID;
    },
  };

  return { repository, subpedidos };
}

function makeSubpedido(id: string, codigoPedido: string, valorPecas = 200): SubpedidoParaRepasse {
  return {
    id,
    pedidoId: crypto.randomUUID(),
    codigoPedido,
    atelieId: ATELIE_ID,
    artesaoId: ARTESAO_ID,
    valorPecasSubpedido: valorPecas,
    comissaoTotalItens: valorPecas * 0.12,
    statusLogistico: 'POSTADO',
    dataEntrega: null,
    tipoChavePixArtesao: 'CPF',
    chavePixCriptografadaArtesao: 'enc:v1:chave-pix-original-cifrada',
  };
}

describe('HU-14 (TC13) · Serviço de Custódia D+7 e Liquidação Automatizada via Pix', () => {
  it('Cenário 1 (BDD): cria repasse em RETIDO_EM_CUSTODIA com snapshot imutável da Chave Pix e comissão', async () => {
    const { repository, subpedidos } = createInMemoryRepasseRepo([
      makeSubpedido(SUBPEDIDO_1, 'ORI-2026-2001', 250),
    ]);
    const service = createRepassePixService({ repository });

    const repasse = await service.criarCustodiaParaSubpedido(SUBPEDIDO_1);
    assert.equal(repasse.status, 'RETIDO_EM_CUSTODIA');
    assert.equal(repasse.valorBrutoPecas, 250);
    assert.equal(repasse.valorComissaoPlataforma, 30);
    assert.equal(repasse.valorLiquidoArtesao, 220);
    assert.equal(repasse.tipoChavePixSnapshot, 'CPF');
    assert.equal(repasse.chavePixCriptografadaSnapshot, 'enc:v1:chave-pix-original-cifrada');

    // Simula artesão alterando a Chave Pix depois da compra: snapshot permanece inalterado
    const subAtual = subpedidos.get(SUBPEDIDO_1)!;
    subpedidos.set(SUBPEDIDO_1, {
      ...subAtual,
      chavePixCriptografadaArtesao: 'enc:v1:chave-pix-nova-posterior',
    });
    const repasseRebuscado = await repository.buscarRepassePorSubpedido(SUBPEDIDO_1);
    assert.equal(repasseRebuscado?.chavePixCriptografadaSnapshot, 'enc:v1:chave-pix-original-cifrada');
  });

  it('Cenário 2 (BDD): confirmação de entrega calcula data_previsao_liberacao como data_entrega + 7 dias corridos', async () => {
    const { repository } = createInMemoryRepasseRepo([
      makeSubpedido(SUBPEDIDO_1, 'ORI-2026-2002', 300),
    ]);
    const service = createRepassePixService({ repository });

    const dataEntregaIso = '2026-12-01T14:30:00.000Z';
    const repasse = await service.confirmarEntregaEIniciarJanelaD7(SUBPEDIDO_1, {
      dataEntrega: dataEntregaIso,
    });

    assert.equal(repasse.status, 'RETIDO_EM_CUSTODIA');
    assert.equal(repasse.dataEntregaConfirmada?.toISOString(), dataEntregaIso);
    assert.equal(
      repasse.dataPrevisaoLiberacao?.toISOString(),
      calcularPrevisaoLiberacaoD7(new Date(dataEntregaIso)).toISOString(),
    );
    assert.equal(repasse.dataPrevisaoLiberacao?.toISOString(), '2026-12-08T14:30:00.000Z');
  });

  it('Cenário 3 e Cenário 4 (BDD): liquida via Pix com Idempotency-Key + E2E BACEN após D+7 e bloqueia congelados por disputa', async () => {
    const { repository } = createInMemoryRepasseRepo([
      makeSubpedido(SUBPEDIDO_1, 'ORI-2026-2003', 200),
      makeSubpedido(SUBPEDIDO_2, 'ORI-2026-2004', 400),
    ]);

    const transferenciasRecebidas: PixTransferenciaInput[] = [];
    const pixProvider: PixTransferenciaProvider = {
      async transferir(input) {
        transferenciasRecebidas.push(input);
        const dt = new Date('2026-12-09T09:00:00.000Z');
        return {
          codigoEndToEndBacen: gerarCodigoEndToEndBacen(dt, input.idempotencyKey),
          liquidadoEm: dt,
        };
      },
    };

    let relogio = new Date('2026-12-01T10:00:00.000Z');
    const service = createRepassePixService({
      repository,
      pixProvider,
      now: () => relogio,
    });

    // Ambos entregues em 01/12/2026 -> previsão D+7 em 08/12/2026
    await service.confirmarEntregaEIniciarJanelaD7(SUBPEDIDO_1, {
      dataEntrega: '2026-12-01T10:00:00.000Z',
    });
    await service.confirmarEntregaEIniciarJanelaD7(SUBPEDIDO_2, {
      dataEntrega: '2026-12-01T10:00:00.000Z',
    });

    // Cenário 4: subpedido 2 abre disputa dentro dos 7 dias -> congela imediatamente
    const congelado = await service.congelarPorDisputa(SUBPEDIDO_2, {
      motivo: 'Avaria física registrada pelo comprador (HU-15)',
    });
    assert.equal(congelado.status, 'CONGELADO_POR_DISPUTA');

    // Antes de D+7 (05/12/2026): job não liquida ninguém
    relogio = new Date('2026-12-05T10:00:00.000Z');
    const antesPrazo = await service.executarRotinaDiariaLiquidacao();
    assert.equal(antesPrazo.liquidados, 0);

    // Após D+7 (09/12/2026): job diário liquida APENAS o subpedido 1 (subpedido 2 segue congelado!)
    relogio = new Date('2026-12-09T09:00:00.000Z');
    const agendador = iniciarJobDiarioLiquidacaoPix({ service, intervaloMs: 60_000 });
    const resultado = await agendador.executarAgora();
    agendador.parar();

    assert.equal(resultado.avaliados, 1);
    assert.equal(resultado.liquidados, 1);
    assert.equal(transferenciasRecebidas.length, 1);
    assert.equal(transferenciasRecebidas[0]?.idempotencyKey, `repasse-pix:${SUBPEDIDO_1}`);
    assert.equal(transferenciasRecebidas[0]?.valorLiquidoReais, 176); // 200 - 12%

    const rep1 = await repository.buscarRepassePorSubpedido(SUBPEDIDO_1);
    const rep2 = await repository.buscarRepassePorSubpedido(SUBPEDIDO_2);
    assert.equal(rep1?.status, 'LIQUIDADO_PIX');
    assert.equal(rep1?.codigoEndToEndBacen?.length, 32);
    assert.ok(rep1?.codigoEndToEndBacen?.startsWith('E18236120'));
    assert.equal(rep2?.status, 'CONGELADO_POR_DISPUTA');
    assert.equal(rep2?.codigoEndToEndBacen, null);

    // Extrato do ateliê soma corretamente sem vazar ciphertext da Chave Pix
    const extrato = await service.listarExtratoAtelie(ATELIE_ID);
    assert.equal(extrato.resumo.totalLiquidadoPix, 176);
    assert.equal(extrato.resumo.totalCongeladoDisputa, 352);
    assert.equal('chavePixCriptografadaSnapshot' in extrato.itens[0]!, false);
  });
});
