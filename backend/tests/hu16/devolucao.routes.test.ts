import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import type { PapelUsuario } from '../../src/generated/prisma/enums.js';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import type {
  AuthIdentityProvider,
  AuthRequestCredentials,
  AuthVerificationResult,
  AuthenticatedIdentity,
} from '../../src/repositories/contracts/auth.contracts.js';
import type {
  DevolucaoRepository,
  RegistrarRetornoEstornoDevolucaoInput,
  RegistrarSolicitacaoDevolucaoInput,
  SubpedidoDevolucaoRecord,
} from '../../src/repositories/contracts/devolucoes.contracts.js';
import { createDevolucaoRoutes } from '../../src/routes/devolucao.routes.js';
import { DevolucaoService } from '../../src/services/devolucao.service.js';

const COMPRADOR_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_ID = '33333333-3333-4333-8333-333333333333';
const SUBPEDIDO_DENTRO_PRAZO_ID = '44444444-4444-4444-8444-444444444444';
const SUBPEDIDO_EXPIRADO_ID = '55555555-5555-4555-8555-555555555555';

const TOKENS: Record<string, AuthenticatedIdentity> = {
  'token-comprador': {
    userId: COMPRADOR_ID,
    email: 'comprador@origem.pe.br',
  },
  'token-admin': {
    userId: ADMIN_ID,
    email: 'admin@origem.pe.br',
  },
};

const fakeAuthProvider: AuthIdentityProvider = {
  async verify(credentials: AuthRequestCredentials): Promise<AuthVerificationResult> {
    const token = credentials.bearerToken ?? '';
    const identity = TOKENS[token];
    if (!identity) {
      return { status: 'UNAUTHENTICATED', reason: 'Token inválido' };
    }
    return { status: 'AUTHENTICATED', identity };
  },
};

class InMemoryDevolucaoRepo implements DevolucaoRepository {
  private readonly subpedidos = new Map<string, SubpedidoDevolucaoRecord>();

  constructor(registros: readonly SubpedidoDevolucaoRecord[]) {
    for (const r of registros) {
      this.subpedidos.set(r.id, r);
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
    if (usuarioId === ADMIN_ID) return 'ADMIN';
    if (usuarioId === COMPRADOR_ID) return 'COMPRADOR';
    return null;
  }

  async registrarSolicitacaoDevolucao(
    input: RegistrarSolicitacaoDevolucaoInput,
  ): Promise<SubpedidoDevolucaoRecord> {
    const atual = this.subpedidos.get(input.subpedidoId);
    if (!atual) throw new Error('Subpedido inexistente');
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
    if (!atual) throw new Error('Subpedido inexistente');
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

describe('HU-16 / TC15 — Rotas HTTP /api/v1/devolucoes', () => {
  let server: http.Server;
  let baseUrl: string;

  before(async () => {
    const agora = new Date('2026-12-02T12:00:00.000Z');
    const repo = new InMemoryDevolucaoRepo([
      {
        id: SUBPEDIDO_DENTRO_PRAZO_ID,
        pedidoId: 'aaaa1111-1111-4111-8111-111111111111',
        compradorId: COMPRADOR_ID,
        atelieId: 'bbbb1111-1111-4111-8111-111111111111',
        atelieNome: 'Ateliê Tracunhaém',
        valorPecasSubpedido: 180,
        valorFreteSubpedido: 20,
        valorTotalSubpedido: 200,
        statusLogistico: 'ENTREGUE',
        dataEntrega: new Date('2026-11-28T12:00:00.000Z'), // 4 dias atrás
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
        criadoEm: new Date('2026-11-24T12:00:00.000Z'),
        itens: [
          {
            id: 'cccc1111-1111-4111-8111-111111111111',
            tituloHistorico: 'Escultura de Cerâmica',
            quantidade: 1,
            precoUnitarioHistorico: 180,
          },
        ],
      },
      {
        id: SUBPEDIDO_EXPIRADO_ID,
        pedidoId: 'aaaa2222-2222-4222-8222-222222222222',
        compradorId: COMPRADOR_ID,
        atelieId: 'bbbb1111-1111-4111-8111-111111111111',
        atelieNome: 'Ateliê Tracunhaém',
        valorPecasSubpedido: 150,
        valorFreteSubpedido: 25,
        valorTotalSubpedido: 175,
        statusLogistico: 'ENTREGUE',
        dataEntrega: new Date('2026-11-20T12:00:00.000Z'), // 12 dias atrás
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
        criadoEm: new Date('2026-11-15T12:00:00.000Z'),
        itens: [],
      },
    ]);

    const service = new DevolucaoService({ repository: repo, now: () => agora });
    const app = express();
    app.use(express.json());
    app.use(
      '/api/v1/devolucoes',
      createDevolucaoRoutes({ authProvider: fakeAuthProvider, devolucaoService: service }),
    );
    app.use(errorHandler);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('retorna 401 quando não há token Bearer', async () => {
    const res = await fetch(`${baseUrl}/api/v1/devolucoes/meus-subpedidos`);
    assert.equal(res.status, 401);
  });

  it('lista subpedidos do comprador com elegibilidade CDC Art. 49', async () => {
    const res = await fetch(`${baseUrl}/api/v1/devolucoes/meus-subpedidos`, {
      headers: { Authorization: 'Bearer token-comprador' },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      dados: Array<{ subpedidoId: string; elegivelArrependimento: boolean }>;
    };
    assert.equal(body.dados.length, 2);
    const dentro = body.dados.find((d) => d.subpedidoId === SUBPEDIDO_DENTRO_PRAZO_ID);
    const expirado = body.dados.find((d) => d.subpedidoId === SUBPEDIDO_EXPIRADO_ID);
    assert.equal(dentro?.elegivelArrependimento, true);
    assert.equal(expirado?.elegivelArrependimento, false);
  });

  it('retorna 422 ao solicitar devolução após o prazo de 7 dias', async () => {
    const res = await fetch(
      `${baseUrl}/api/v1/devolucoes/subpedidos/${SUBPEDIDO_EXPIRADO_ID}/solicitar`,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-comprador',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      },
    );
    assert.equal(res.status, 422);
  });

  it('aprova solicitação tempestiva (201) e conclui estorno integral via admin (200)', async () => {
    const resSolicitar = await fetch(
      `${baseUrl}/api/v1/devolucoes/subpedidos/${SUBPEDIDO_DENTRO_PRAZO_ID}/solicitar`,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-comprador',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      },
    );
    assert.equal(resSolicitar.status, 201);
    const bodySolicitar = (await resSolicitar.json()) as {
      dados: {
        statusLogistico: string;
        devolucao: { codigoPostagemReversa: string; repasseArtesaoCongelado: boolean };
      };
    };
    assert.equal(bodySolicitar.dados.statusLogistico, 'DEVOLUCAO_SOLICITADA');
    assert.match(bodySolicitar.dados.devolucao.codigoPostagemReversa, /^COR-REV-/);
    assert.equal(bodySolicitar.dados.devolucao.repasseArtesaoCongelado, true);

    const resCompradorConfirmar = await fetch(
      `${baseUrl}/api/v1/devolucoes/subpedidos/${SUBPEDIDO_DENTRO_PRAZO_ID}/confirmar-retorno`,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-comprador',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ codigoRastreioReverso: 'BR111222333PE', pacoteIntegro: true }),
      },
    );
    assert.equal(resCompradorConfirmar.status, 403);

    // pacoteIntegro é obrigatório: omiti-lo não pode liberar o estorno por padrão.
    const resSemPacoteIntegro = await fetch(
      `${baseUrl}/api/v1/devolucoes/subpedidos/${SUBPEDIDO_DENTRO_PRAZO_ID}/confirmar-retorno`,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-admin',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ codigoRastreioReverso: 'BR111222333PE' }),
      },
    );
    assert.equal(resSemPacoteIntegro.status, 400);

    const resAdminConfirmar = await fetch(
      `${baseUrl}/api/v1/devolucoes/subpedidos/${SUBPEDIDO_DENTRO_PRAZO_ID}/confirmar-retorno`,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-admin',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ codigoRastreioReverso: 'BR111222333PE', pacoteIntegro: true }),
      },
    );
    assert.equal(resAdminConfirmar.status, 200);
    const bodyAdmin = (await resAdminConfirmar.json()) as {
      dados: {
        devolucao: {
          status: string;
          valorEstornoIntegral: number;
          repasseArtesaoCancelado: boolean;
        };
      };
    };
    assert.equal(bodyAdmin.dados.devolucao.status, 'CONCLUIDA_ESTORNADA');
    assert.equal(bodyAdmin.dados.devolucao.valorEstornoIntegral, 200);
    assert.equal(bodyAdmin.dados.devolucao.repasseArtesaoCancelado, true);
  });
});
