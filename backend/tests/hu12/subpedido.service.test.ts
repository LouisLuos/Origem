import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CotacaoFretePorOrigem } from '../../src/repositories/contracts/frete.contracts.js';
import type {
  EnderecoEntregaSnapshot,
  ItemPedidoSnapshot,
} from '../../src/repositories/contracts/pedidosPagamentos.contracts.js';
import {
  SUBPEDIDO_ERROR_CODES,
  type SubpedidoDetalhado,
  type SubpedidoRepository,
} from '../../src/repositories/contracts/subpedidos.contracts.js';
import { construirSubpedidosParaPedido } from '../../src/services/subpedidoDesmembramento.service.js';
import { createSubpedidoEtiquetaService } from '../../src/services/subpedidoEtiqueta.service.js';
import { AppError } from '../../src/utils/AppError.js';

const ENDERECO_FAKE: EnderecoEntregaSnapshot = {
  nomeDestinatario: 'Comprador Origem',
  cep: '50030230',
  logradouro: 'Rua do Bom Jesus',
  numero: '120',
  bairro: 'Recife Antigo',
  cidade: 'Recife',
  uf: 'PE',
};

describe('HU-12 / TC05 — Desmembramento exato de pedido consolidado multi-origem', () => {
  it('gera exatamente 3 subpedidos independentes para pedido com 3 ateliês distintos e fixa valores históricos imutáveis', () => {
    const itensSnapshot: ItemPedidoSnapshot[] = [
      {
        pecaId: 'peca-1',
        titulo: 'Caboclo de Lança em Cerâmica',
        atelieId: 'atelie-1',
        atelieNome: 'Ateliê Tracunhaém',
        poloCultural: 'Tracunhaém',
        quantidade: 2,
        precoUnitario: 125.5,
        subtotalItem: 251,
        isFragil: true,
      },
      {
        pecaId: 'peca-2',
        titulo: 'Xilogravura de Cordel',
        atelieId: 'atelie-2',
        atelieNome: 'Ateliê Bezerros',
        poloCultural: 'Bezerros',
        quantidade: 1,
        precoUnitario: 89.9,
        subtotalItem: 89.9,
        isFragil: false,
      },
      {
        pecaId: 'peca-3',
        titulo: 'Banda de Pífanos em Barro',
        atelieId: 'atelie-3',
        atelieNome: 'Ateliê Alto do Moura',
        poloCultural: 'Caruaru',
        quantidade: 1,
        precoUnitario: 310,
        subtotalItem: 310,
        isFragil: true,
      },
      {
        pecaId: 'peca-4',
        titulo: 'Miniatura de Boi',
        atelieId: 'atelie-3',
        atelieNome: 'Ateliê Alto do Moura',
        poloCultural: 'Caruaru',
        quantidade: 3,
        precoUnitario: 40,
        subtotalItem: 120,
        isFragil: false,
      },
    ];

    const fretesPorOrigem: CotacaoFretePorOrigem[] = [
      {
        atelieId: 'atelie-1',
        atelieNome: 'Ateliê Tracunhaém',
        cepOrigem: '55805000',
        valorBrl: 24.5,
        prazoEstimadoDias: 3,
        pesoTotalGramas: 1200,
        provedor: 'sandbox',
      },
      {
        atelieId: 'atelie-2',
        atelieNome: 'Ateliê Bezerros',
        cepOrigem: '55660000',
        valorBrl: 18,
        prazoEstimadoDias: 4,
        pesoTotalGramas: 300,
        provedor: 'sandbox',
      },
      {
        atelieId: 'atelie-3',
        atelieNome: 'Ateliê Alto do Moura',
        cepOrigem: '55002000',
        valorBrl: 32.25,
        prazoEstimadoDias: 5,
        pesoTotalGramas: 1500,
        provedor: 'sandbox',
      },
    ];

    const aprovadoEm = new Date('2026-12-01T14:00:00-03:00');
    const subpedidos = construirSubpedidosParaPedido({
      itensSnapshot,
      fretesPorOrigem,
      aprovadoEm,
      taxaComissaoPlataforma: 0.1,
    });

    assert.equal(subpedidos.length, 3);

    const sub1 = subpedidos.find((s) => s.atelieId === 'atelie-1')!;
    const sub2 = subpedidos.find((s) => s.atelieId === 'atelie-2')!;
    const sub3 = subpedidos.find((s) => s.atelieId === 'atelie-3')!;

    assert.equal(sub1.valorPecasDecimal, '251.00');
    assert.equal(sub1.valorFreteDecimal, '24.50');
    assert.equal(sub1.valorTotalDecimal, '275.50');
    assert.equal(sub1.contemPecaFragil, true);
    assert.equal(sub1.itens.length, 1);
    assert.equal(sub1.itens[0]!.precoUnitarioHistoricoDecimal, '125.50');
    assert.equal(sub1.itens[0]!.comissaoPlataformaHistoricaDecimal, '25.10');

    assert.equal(sub2.valorPecasDecimal, '89.90');
    assert.equal(sub2.valorFreteDecimal, '18.00');
    assert.equal(sub2.valorTotalDecimal, '107.90');
    assert.equal(sub2.contemPecaFragil, false);
    assert.equal(sub2.itens[0]!.comissaoPlataformaHistoricaDecimal, '8.99');

    assert.equal(sub3.valorPecasDecimal, '430.00');
    assert.equal(sub3.valorFreteDecimal, '32.25');
    assert.equal(sub3.valorTotalDecimal, '462.25');
    assert.equal(sub3.contemPecaFragil, true);
    assert.equal(sub3.itens.length, 2);
    assert.equal(sub3.itens[0]!.comissaoPlataformaHistoricaDecimal, '31.00');
    assert.equal(sub3.itens[1]!.comissaoPlataformaHistoricaDecimal, '12.00');

    // Data limite de 7 dias úteis posterior à aprovação
    assert.ok(sub1.dataLimitePostagem.getTime() > aprovadoEm.getTime());
  });
});

describe('HU-12 / TC11 — Trava de Peças Frágeis (HTTP 428) na Emissão de Etiqueta', () => {
  function criarRepoEmMemoria(iniciais: SubpedidoDetalhado[]): SubpedidoRepository {
    const mapa = new Map<string, SubpedidoDetalhado>(iniciais.map((s) => [s.id, { ...s }]));
    return {
      async listarPorAtelie(atelieId) {
        return Array.from(mapa.values()).filter((s) => s.atelieId === atelieId);
      },
      async buscarPorIdENoAtelie(subpedidoId, atelieId) {
        const encontrado = mapa.get(subpedidoId);
        return encontrado && encontrado.atelieId === atelieId ? encontrado : null;
      },
      async registrarAceiteGuiaFragil({ subpedidoId, atelieId, usuarioId, aceitoEm }) {
        const atual = mapa.get(subpedidoId);
        if (!atual || atual.atelieId !== atelieId) return null;
        const prox: SubpedidoDetalhado = {
          ...atual,
          guiaFragilAceito: true,
          guiaFragilAceitoEm: aceitoEm.toISOString(),
          guiaFragilAceitoPorUsuarioId: usuarioId,
        };
        mapa.set(subpedidoId, prox);
        return prox;
      },
      async registrarEmissaoEtiqueta({ subpedidoId, atelieId, etiquetaCodigo, valorSeguroDecimal, emitidaEm }) {
        const atual = mapa.get(subpedidoId);
        if (!atual || atual.atelieId !== atelieId) return null;
        const prox: SubpedidoDetalhado = {
          ...atual,
          etiquetaCodigo,
          etiquetaValorSeguro: Number(valorSeguroDecimal),
          etiquetaEmitidaEm: emitidaEm.toISOString(),
        };
        mapa.set(subpedidoId, prox);
        return prox;
      },
    };
  }

  const subFragil: SubpedidoDetalhado = {
    id: 'sub-fragil-1',
    pedidoId: 'ped-1',
    codigoPedido: 'ORG-2026-0001',
    atelieId: 'atelie-1',
    atelieNome: 'Ateliê Cerâmica Tracunhaém',
    valorPecasSubpedido: 220,
    valorFreteSubpedido: 25,
    valorTotalSubpedido: 245,
    contemPecaFragil: true,
    guiaFragilAceito: false,
    guiaFragilAceitoEm: null,
    guiaFragilAceitoPorUsuarioId: null,
    etiquetaCodigo: null,
    etiquetaValorSeguro: null,
    etiquetaEmitidaEm: null,
    statusLogistico: 'AGUARDANDO_POSTAGEM',
    codigoRastreio: null,
    dataLimitePostagem: '2026-12-10T23:59:59.000Z',
    dataPostagem: null,
    dataEntrega: null,
    criadoEm: '2026-12-01T14:00:00.000Z',
    enderecoEntrega: ENDERECO_FAKE,
    itens: [
      {
        id: 'item-1',
        subpedidoId: 'sub-fragil-1',
        pecaId: 'peca-ceramica-1',
        tituloHistorico: 'Pote de Cerâmica Figurativa',
        quantidade: 1,
        isFragilHistorico: true,
        precoUnitarioHistorico: 220,
        comissaoPlataformaHistorica: 22,
      },
    ],
  };

  const subNormal: SubpedidoDetalhado = {
    ...subFragil,
    id: 'sub-normal-2',
    atelieId: 'atelie-2',
    atelieNome: 'Ateliê Xilogravura Bezerros',
    valorPecasSubpedido: 95,
    valorFreteSubpedido: 15,
    valorTotalSubpedido: 110,
    contemPecaFragil: false,
    itens: [
      {
        id: 'item-2',
        subpedidoId: 'sub-normal-2',
        pecaId: 'peca-xilo-1',
        tituloHistorico: 'Gravura de Cordel',
        quantidade: 1,
        isFragilHistorico: false,
        precoUnitarioHistorico: 95,
        comissaoPlataformaHistorica: 9.5,
      },
    ],
  };

  it('bloqueia emissão de etiqueta com HTTP 428 até confirmar aceite do guia de peças frágeis e libera após aceite', async () => {
    const service = createSubpedidoEtiquetaService({
      repository: criarRepoEmMemoria([subFragil, subNormal]),
      now: () => new Date('2026-12-01T15:00:00.000Z'),
    });

    await assert.rejects(
      () => service.emitirEtiqueta({ atelieId: 'atelie-1', subpedidoId: 'sub-fragil-1' }),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 428);
        assert.equal(err.code, SUBPEDIDO_ERROR_CODES.GUIA_EMBALAGEM_FRAGIL_NAO_ACEITO);
        return true;
      },
    );

    const aceite = await service.aceitarGuiaEmbalagemFragil({
      atelieId: 'atelie-1',
      subpedidoId: 'sub-fragil-1',
      usuarioId: 'user-titular-1',
    });
    assert.equal(aceite.subpedido.guiaFragilAceito, true);
    assert.ok(aceite.guiaPassos.length >= 3);

    const etiqueta = await service.emitirEtiqueta({
      atelieId: 'atelie-1',
      subpedidoId: 'sub-fragil-1',
    });
    assert.equal(etiqueta.seguroCargaAtivo, true);
    assert.equal(etiqueta.declaracaoValorSeguroBrl, 220);
    assert.equal(etiqueta.contemPecaFragil, true);
    assert.equal(etiqueta.guiaFragilAceito, true);
    assert.match(etiqueta.etiquetaCodigo, /^ETQ-/);
  });

  it('permite emissão direta da etiqueta para subpedido sem peça frágil', async () => {
    const service = createSubpedidoEtiquetaService({
      repository: criarRepoEmMemoria([subFragil, subNormal]),
      now: () => new Date('2026-12-01T15:00:00.000Z'),
    });

    const etiqueta = await service.emitirEtiqueta({
      atelieId: 'atelie-2',
      subpedidoId: 'sub-normal-2',
    });
    assert.equal(etiqueta.declaracaoValorSeguroBrl, 95);
    assert.equal(etiqueta.contemPecaFragil, false);
    assert.equal(etiqueta.seguroCargaAtivo, true);
  });
});
