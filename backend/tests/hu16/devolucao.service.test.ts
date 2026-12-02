import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { PapelUsuario } from '../../src/generated/prisma/enums.js';
import type {
  DevolucaoRepository,
  RegistrarRetornoEstornoDevolucaoInput,
  RegistrarSolicitacaoDevolucaoInput,
  SubpedidoDevolucaoRecord,
} from '../../src/repositories/contracts/devolucoes.contracts.js';
import { DevolucaoService } from '../../src/services/devolucao.service.js';
import { AppError } from '../../src/utils/AppError.js';

const COMPRADOR_ID = '11111111-1111-4111-8111-111111111111';
const OUTRO_COMPRADOR_ID = '22222222-2222-4222-8222-222222222222';
const ADMIN_ID = '33333333-3333-4333-8333-333333333333';
const SUBPEDIDO_ID = '44444444-4444-4444-8444-444444444444';
const PEDIDO_ID = '55555555-5555-4555-8555-555555555555';
const ATELIE_ID = '66666666-6666-4666-8666-666666666666';

function criarSubpedidoBase(
  overrides: Partial<SubpedidoDevolucaoRecord> = {},
): SubpedidoDevolucaoRecord {
  return {
    id: SUBPEDIDO_ID,
    pedidoId: PEDIDO_ID,
    compradorId: COMPRADOR_ID,
    atelieId: ATELIE_ID,
    atelieNome: 'Ateliê Barro do Alto do Moura',
    valorPecasSubpedido: 240,
    valorFreteSubpedido: 35,
    valorTotalSubpedido: 275,
    statusLogistico: 'ENTREGUE',
    dataEntrega: new Date('2026-11-25T10:00:00.000Z'),
    devolucaoStatus: null,
    devolucaoSolicitadaEm: null,
    codigoPostagemReversa: null,
    prazoPostagemReversaEm: null,
    codigoRastreioReverso: null,
    devolucaoRetornoConfirmadoEm: null,
    devolucaoRepasseCongelado: false,
    devolucaoRepasseCancelado: false,
    valorEstornoDevolucao: null,
    referenciaEstornoDevolucao: null,
    devolucaoObservacaoComprador: null,
    criadoEm: new Date('2026-11-20T10:00:00.000Z'),
    itens: [
      {
        id: '77777777-7777-4777-8777-777777777777',
        tituloHistorico: 'Moringa de Barro Pintada à Mão',
        quantidade: 1,
        precoUnitarioHistorico: 240,
      },
    ],
    ...overrides,
  };
}

class InMemoryDevolucaoRepository implements DevolucaoRepository {
  private readonly subpedidos = new Map<string, SubpedidoDevolucaoRecord>();
  private readonly papeis = new Map<string, PapelUsuario>();

  constructor(
    registros: readonly SubpedidoDevolucaoRecord[],
    papeis: Record<string, PapelUsuario> = {},
  ) {
    for (const r of registros) {
      this.subpedidos.set(r.id, r);
    }
    for (const [id, papel] of Object.entries(papeis)) {
      this.papeis.set(id, papel);
    }
  }

  async findSubpedidoById(subpedidoId: string): Promise<SubpedidoDevolucaoRecord | null> {
    return this.subpedidos.get(subpedidoId) ?? null;
  }

  async listSubpedidosByComprador(
    compradorId: string,
  ): Promise<readonly SubpedidoDevolucaoRecord[]> {
    return Array.from(this.subpedidos.values()).filter((s) => s.compradorId === compradorId);
  }

  async findPapelUsuario(usuarioId: string): Promise<PapelUsuario | null> {
    return this.papeis.get(usuarioId) ?? null;
  }

  async registrarSolicitacaoDevolucao(
    input: RegistrarSolicitacaoDevolucaoInput,
  ): Promise<SubpedidoDevolucaoRecord> {
    const atual = this.subpedidos.get(input.subpedidoId);
    if (!atual) {
      throw new Error('Subpedido não encontrado em memória');
    }
    const atualizado: SubpedidoDevolucaoRecord = {
      ...atual,
      statusLogistico: 'DEVOLUCAO_SOLICITADA',
      devolucaoStatus: 'SOLICITADA_AGUARDANDO_POSTAGEM',
      devolucaoSolicitadaEm: input.solicitadaEm,
      codigoPostagemReversa: input.codigoPostagemReversa,
      prazoPostagemReversaEm: input.prazoPostagemReversaEm,
      devolucaoRepasseCongelado: true,
      devolucaoObservacaoComprador: input.observacaoComprador,
    };
    this.subpedidos.set(atual.id, atualizado);
    return atualizado;
  }

  async registrarRetornoEEstorno(
    input: RegistrarRetornoEstornoDevolucaoInput,
  ): Promise<SubpedidoDevolucaoRecord> {
    const atual = this.subpedidos.get(input.subpedidoId);
    if (!atual) {
      throw new Error('Subpedido não encontrado em memória');
    }
    const atualizado: SubpedidoDevolucaoRecord = {
      ...atual,
      devolucaoStatus: 'CONCLUIDA_ESTORNADA',
      codigoRastreioReverso: input.codigoRastreioReverso,
      devolucaoRetornoConfirmadoEm: input.retornoConfirmadoEm,
      devolucaoRepasseCongelado: true,
      devolucaoRepasseCancelado: true,
      valorEstornoDevolucao: input.valorEstornoDevolucao,
      referenciaEstornoDevolucao: input.referenciaEstornoDevolucao,
    };
    this.subpedidos.set(atual.id, atualizado);
    return atualizado;
  }
}

describe('HU-16 / TC15 — DevolucaoService (Direito de Arrependimento CDC Art. 49)', () => {
  it('Cenário 1: aprova devolução tempestiva em até 7 dias, gera código reverso gratuito Correios e congela repasse', async () => {
    const entrega = new Date('2026-11-25T10:00:00.000Z');
    const dia5AposEntrega = new Date('2026-11-30T10:00:00.000Z');
    const repo = new InMemoryDevolucaoRepository([
      criarSubpedidoBase({ dataEntrega: entrega }),
    ]);
    const service = new DevolucaoService({
      repository: repo,
      now: () => dia5AposEntrega,
    });

    const resultado = await service.solicitarDevolucaoPorArrependimento({
      subpedidoId: SUBPEDIDO_ID,
      usuarioId: COMPRADOR_ID,
      observacao: null,
    });

    assert.equal(resultado.statusLogistico, 'DEVOLUCAO_SOLICITADA');
    assert.ok(resultado.devolucao);
    assert.equal(resultado.devolucao.status, 'SOLICITADA_AGUARDANDO_POSTAGEM');
    assert.equal(resultado.devolucao.custoPostagemComprador, 0);
    assert.equal(resultado.devolucao.transportadora, 'CORREIOS');
    assert.match(resultado.devolucao.codigoPostagemReversa ?? '', /^COR-REV-[A-F0-9]{10}$/);
    assert.equal(resultado.devolucao.repasseArtesaoCongelado, true);
    assert.equal(resultado.devolucao.repasseArtesaoCancelado, false);
  });

  it('Cenário 2: bloqueia devolução após 7 dias corridos da entrega (8º dia) com HTTP 422', async () => {
    const entrega = new Date('2026-11-20T10:00:00.000Z');
    const dia8AposEntrega = new Date('2026-11-28T10:00:01.000Z');
    const repo = new InMemoryDevolucaoRepository([
      criarSubpedidoBase({ dataEntrega: entrega }),
    ]);
    const service = new DevolucaoService({
      repository: repo,
      now: () => dia8AposEntrega,
    });

    const listagem = await service.listarSubpedidosDoComprador(COMPRADOR_ID);
    assert.equal(listagem.length, 1);
    assert.equal(listagem[0]?.elegivelArrependimento, false);
    assert.match(listagem[0]?.motivoInelegibilidade ?? '', /7 dias corridos/i);

    await assert.rejects(
      () =>
        service.solicitarDevolucaoPorArrependimento({
          subpedidoId: SUBPEDIDO_ID,
          usuarioId: COMPRADOR_ID,
          observacao: null,
        }),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 422);
        assert.equal(err.code, 'PRAZO_7_DIAS_CDC_EXPIRADO');
        return true;
      },
    );
  });

  it('Cenário 3: confirma retorno físico íntegro, estorna 100% ao comprador e cancela repasse ao artesão', async () => {
    const entrega = new Date('2026-11-25T10:00:00.000Z');
    const solicitacaoEm = new Date('2026-11-27T12:00:00.000Z');
    const retornoEm = new Date('2026-12-01T15:30:00.000Z');
    let relogio = solicitacaoEm;

    const repo = new InMemoryDevolucaoRepository(
      [criarSubpedidoBase({ dataEntrega: entrega })],
      {
        [COMPRADOR_ID]: 'COMPRADOR',
        [ADMIN_ID]: 'ADMIN',
      },
    );
    const service = new DevolucaoService({
      repository: repo,
      now: () => relogio,
    });

    await service.solicitarDevolucaoPorArrependimento({
      subpedidoId: SUBPEDIDO_ID,
      usuarioId: COMPRADOR_ID,
      observacao: 'Desistência sem motivo (CDC Art. 49)',
    });

    relogio = retornoEm;
    const estornado = await service.confirmarRetornoFisicoEEstornar({
      subpedidoId: SUBPEDIDO_ID,
      usuarioId: ADMIN_ID,
      codigoRastreioReverso: 'BR123456789PE',
      pacoteIntegro: true,
    });

    assert.ok(estornado.devolucao);
    assert.equal(estornado.devolucao.status, 'CONCLUIDA_ESTORNADA');
    assert.equal(estornado.devolucao.valorEstornoIntegral, 275);
    assert.match(estornado.devolucao.referenciaEstorno ?? '', /^EST-CDC-[A-F0-9]{12}$/);
    assert.equal(estornado.devolucao.codigoRastreioReverso, 'BR123456789PE');
    assert.equal(estornado.devolucao.repasseArtesaoCongelado, true);
    assert.equal(estornado.devolucao.repasseArtesaoCancelado, true);
  });

  it('rejeita solicitação por comprador não titular (403) e confirmação por não-admin (403)', async () => {
    const repo = new InMemoryDevolucaoRepository(
      [criarSubpedidoBase()],
      {
        [COMPRADOR_ID]: 'COMPRADOR',
        [OUTRO_COMPRADOR_ID]: 'COMPRADOR',
      },
    );
    const service = new DevolucaoService({
      repository: repo,
      now: () => new Date('2026-11-27T10:00:00.000Z'),
    });

    await assert.rejects(
      () =>
        service.solicitarDevolucaoPorArrependimento({
          subpedidoId: SUBPEDIDO_ID,
          usuarioId: OUTRO_COMPRADOR_ID,
          observacao: null,
        }),
      (err: unknown) => err instanceof AppError && err.statusCode === 403,
    );

    await service.solicitarDevolucaoPorArrependimento({
      subpedidoId: SUBPEDIDO_ID,
      usuarioId: COMPRADOR_ID,
      observacao: null,
    });

    await assert.rejects(
      () =>
        service.confirmarRetornoFisicoEEstornar({
          subpedidoId: SUBPEDIDO_ID,
          usuarioId: COMPRADOR_ID,
          codigoRastreioReverso: 'BR999888777PE',
          pacoteIntegro: true,
        }),
      (err: unknown) =>
        err instanceof AppError &&
        err.statusCode === 403 &&
        err.code === 'PERMISSAO_ADMIN_OBRIGATORIA',
    );
  });

  it('rejeita duplicidade de solicitação (409) e estorno automático quando pacote não retorna íntegro (422)', async () => {
    const repo = new InMemoryDevolucaoRepository(
      [criarSubpedidoBase()],
      { [ADMIN_ID]: 'ADMIN' },
    );
    const service = new DevolucaoService({
      repository: repo,
      now: () => new Date('2026-11-27T10:00:00.000Z'),
    });

    await service.solicitarDevolucaoPorArrependimento({
      subpedidoId: SUBPEDIDO_ID,
      usuarioId: COMPRADOR_ID,
      observacao: null,
    });

    await assert.rejects(
      () =>
        service.solicitarDevolucaoPorArrependimento({
          subpedidoId: SUBPEDIDO_ID,
          usuarioId: COMPRADOR_ID,
          observacao: null,
        }),
      (err: unknown) =>
        err instanceof AppError &&
        err.statusCode === 409 &&
        err.code === 'DEVOLUCAO_JA_SOLICITADA',
    );

    await assert.rejects(
      () =>
        service.confirmarRetornoFisicoEEstornar({
          subpedidoId: SUBPEDIDO_ID,
          usuarioId: ADMIN_ID,
          codigoRastreioReverso: 'BR555444333PE',
          pacoteIntegro: false,
        }),
      (err: unknown) =>
        err instanceof AppError &&
        err.statusCode === 422 &&
        err.code === 'PACOTE_NAO_INTEGRO',
    );
  });
});
