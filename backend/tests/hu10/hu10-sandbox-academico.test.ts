import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { Server } from 'node:http';
import { describe, it } from 'node:test';
import express, { type Request } from 'express';
import { parseEnv } from '../../src/config/env.js';
import {
  createFreteProviderFromEnv,
  validarConfiguracaoProvedorFrete,
} from '../../src/integrations/frete.provider.js';
import { LocalSandboxPaymentGateway } from '../../src/integrations/localSandbox.gateway.js';
import {
  createPaymentGatewayFromEnv,
  validarConfiguracaoGatewayPagamento,
} from '../../src/integrations/paymentGateway.factory.js';
import { StubFreteProvider } from '../../src/integrations/stubFrete.provider.js';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import type { AuthIdentityProvider } from '../../src/repositories/contracts/auth.contracts.js';
import type { NotificacaoOutboxRelay } from '../../src/repositories/contracts/notificacaoOutbox.contracts.js';
import type {
  PedidoDetalhado,
  ProcessamentoWebhookResultado,
  StatusPedidoDominio,
} from '../../src/repositories/contracts/pedidosPagamentos.contracts.js';
import type { PrismaPedidoPagamentoRepository } from '../../src/repositories/prismaPedidoPagamento.repository.js';
import type { GrupoReservaCheckoutCarregado } from '../../src/repositories/prismaReserva.repository.js';
import { createPagamentoRoutes } from '../../src/routes/pagamento.routes.js';
import { createPedidoRoutes } from '../../src/routes/pedido.routes.js';
import { createCheckoutPagamentoService } from '../../src/services/checkoutPagamento.service.js';
import {
  construirSubpedidosParaPedido,
  type SubpedidoPlanejado,
} from '../../src/services/subpedidoDesmembramento.service.js';
import { AppError } from '../../src/utils/AppError.js';
import { centavosParaNumero } from '../../src/utils/dinheiro.util.js';

const COMPRADOR_ID = '11111111-1111-4111-8111-111111111111';
const ATELIE_CARUARU_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ATELIE_TRACUNHAEM_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PECA_CARUARU_ID = '66666666-6666-4666-8666-666666666666';
const PECA_TRACUNHAEM_ID = '77777777-7777-4777-8777-777777777777';

const ENDERECO_RECIFE = {
  nomeDestinatario: 'Maria Artesanato',
  email: 'maria@origem.pe.br',
  telefone: '81999998888',
  cep: '50010000',
  logradouro: 'Rua da Aurora',
  numero: '123',
  bairro: 'Boa Vista',
  cidade: 'Recife',
  uf: 'PE',
};

const stubAuthProvider: AuthIdentityProvider = {
  async verify(credentials) {
    if (credentials.bearerToken === 'tok_comprador_sandbox') {
      return {
        status: 'AUTHENTICATED',
        identity: { userId: COMPRADOR_ID, email: 'maria@origem.pe.br' },
      };
    }
    return { status: 'UNAUTHENTICATED', reason: 'Token ausente ou inválido.' };
  },
};

/**
 * Repositório STUB em memória (escopo acadêmico) com controle real de estoque, reservas,
 * idempotência de checkout, deduplicação de webhooks, desmembramento em subpedidos e outbox.
 */
function createStatefulSandboxRepository(initialStock: Record<string, number>) {
  const estoque = new Map<string, number>(Object.entries(initialStock));
  const reservas = new Map<
    string,
    { grupo: GrupoReservaCheckoutCarregado; status: 'ATIVA' | 'CONFIRMADA' | 'CANCELADA' | 'EXPIRADA' }
  >();
  const pedidos = new Map<string, PedidoDetalhado>();
  const idempotencyCheckout = new Map<string, { payloadHash: string; pedidoId: string }>();
  const webhooksRecebidos = new Set<string>();
  const subpedidosPorPedido = new Map<string, readonly SubpedidoPlanejado[]>();
  const outboxEventos: Array<{ pedidoId: string; tipoEvento: string }> = [];

  function reservarParaTeste(
    grupoId: string,
    itens: GrupoReservaCheckoutCarregado['itens'],
    expiraEm: Date,
  ): void {
    for (const item of itens) {
      const disponivel = estoque.get(item.pecaId) ?? 0;
      if (disponivel < item.quantidade) {
        throw new AppError('Estoque insuficiente para reserva.', 409, 'ESTOQUE_INSUFICIENTE');
      }
      estoque.set(item.pecaId, disponivel - item.quantidade);
    }
    reservas.set(grupoId, {
      status: 'ATIVA',
      grupo: {
        grupoId,
        usuarioId: COMPRADOR_ID,
        expiraEm,
        comprador: {
          usuarioId: COMPRADOR_ID,
          nome: 'Maria Artesanato',
          email: 'maria@origem.pe.br',
          cpfCnpj: '12345678909',
          telefoneWhatsapp: '81999998888',
        },
        itens,
      },
    });
  }

  function devolverEstoqueReserva(grupoId: string, novoStatus: 'CANCELADA' | 'EXPIRADA'): number {
    const entry = reservas.get(grupoId);
    if (!entry || entry.status !== 'ATIVA') return 0;
    entry.status = novoStatus;
    let devolvidas = 0;
    for (const item of entry.grupo.itens) {
      estoque.set(item.pecaId, (estoque.get(item.pecaId) ?? 0) + item.quantidade);
      devolvidas += item.quantidade;
    }
    return devolvidas;
  }

  function aprovarPedido(pedido: PedidoDetalhado, agora: Date): {
    readonly pedidoAtualizado: PedidoDetalhado;
    readonly outboxRegistrado: boolean;
  } {
    const reserva = reservas.get(pedido.reservaGrupoId);
    if (reserva && reserva.status === 'ATIVA') {
      reserva.status = 'CONFIRMADA';
    }

    let outboxRegistrado = false;
    if (!subpedidosPorPedido.has(pedido.id)) {
      const subpedidos = construirSubpedidosParaPedido({
        itensSnapshot: pedido.itens,
        fretesPorOrigem: pedido.fretesPorOrigem,
        aprovadoEm: agora,
      });
      subpedidosPorPedido.set(pedido.id, subpedidos);
      outboxEventos.push({ pedidoId: pedido.id, tipoEvento: 'PagamentoAprovado' });
      outboxRegistrado = true;
    }

    const atualizado: PedidoDetalhado = {
      ...pedido,
      status: 'APROVADO',
      subpedidosGerados: true,
      pagoEm: agora.toISOString(),
      pagamentoAtual: pedido.pagamentoAtual
        ? {
            ...pedido.pagamentoAtual,
            status: 'APROVADO',
            aprovadoEm: agora.toISOString(),
          }
        : null,
    };
    pedidos.set(atualizado.id, atualizado);
    return { pedidoAtualizado: atualizado, outboxRegistrado };
  }

  function recusarOuExpirarPedido(
    pedido: PedidoDetalhado,
    novoStatusPedido: Extract<StatusPedidoDominio, 'RECUSADO' | 'EXPIRADO' | 'CANCELADO'>,
    agora: Date,
    motivo?: string,
  ): PedidoDetalhado {
    devolverEstoqueReserva(
      pedido.reservaGrupoId,
      novoStatusPedido === 'EXPIRADO' ? 'EXPIRADA' : 'CANCELADA',
    );
    const atualizado: PedidoDetalhado = {
      ...pedido,
      status: novoStatusPedido,
      canceladoEm: agora.toISOString(),
      pagamentoAtual: pedido.pagamentoAtual
        ? {
            ...pedido.pagamentoAtual,
            status: novoStatusPedido === 'EXPIRADO' ? 'EXPIRADO' : 'RECUSADO',
            recusadoEm: agora.toISOString(),
            erroSanitizado: motivo ?? pedido.pagamentoAtual.erroSanitizado,
          }
        : null,
    };
    pedidos.set(atualizado.id, atualizado);
    return atualizado;
  }

  const repository: PrismaPedidoPagamentoRepository = {
    async buscarPorIdempotencyKey(usuarioId, idempotencyKey) {
      const found = idempotencyCheckout.get(`${usuarioId}:${idempotencyKey}`);
      if (!found) return null;
      const pedido = pedidos.get(found.pedidoId);
      if (!pedido) return null;
      return { payloadHash: found.payloadHash, pedido };
    },

    async carregarGrupoReservaAtiva(reservaGrupoId, usuarioId, agora = new Date()) {
      const entry = reservas.get(reservaGrupoId);
      if (!entry || entry.grupo.usuarioId !== usuarioId) {
        throw new AppError('Reserva não encontrada.', 404);
      }
      if (entry.status !== 'ATIVA' || entry.grupo.expiraEm.getTime() <= agora.getTime()) {
        devolverEstoqueReserva(reservaGrupoId, 'EXPIRADA');
        throw new AppError('A reserva expirou antes da conclusão do checkout.', 409, 'RESERVA_EXPIRADA');
      }
      return entry.grupo;
    },

    async iniciarPedidoEPagamentoAntesGateway(input) {
      const key = `${input.usuarioId}:${input.idempotencyKey}`;
      const existing = idempotencyCheckout.get(key);
      if (existing) {
        const pedido = pedidos.get(existing.pedidoId)!;
        return {
          jaExistiaPorIdempotencia: true,
          payloadHash: existing.payloadHash,
          pedido,
        };
      }

      const pedidoId = crypto.randomUUID();
      const pagamentoId = crypto.randomUUID();
      const codigoPedido = `OR-SBX-${pedidoId.slice(0, 6).toUpperCase()}`;
      const pagamentoIdempotencyKey = `pgto:${pedidoId}:${input.metodoPagamento}`;

      const pedido: PedidoDetalhado = {
        id: pedidoId,
        codigoPedido,
        usuarioId: input.usuarioId,
        reservaGrupoId: input.reservaGrupoId,
        status: 'PENDENTE_PAGAMENTO',
        metodoPagamento: input.metodoPagamento,
        valorTotalPecas: centavosParaNumero(input.valorTotalPecasCentavos),
        valorTotalFrete: centavosParaNumero(input.valorTotalFreteCentavos),
        valorTotalPedido: centavosParaNumero(input.valorTotalPedidoCentavos),
        enderecoEntrega: input.enderecoEntrega,
        fretesPorOrigem: input.fretesPorOrigem,
        itens: input.itensSnapshot,
        subpedidosGerados: false,
        reconciliacaoMotivo: null,
        criadoEm: input.agora.toISOString(),
        pagoEm: null,
        canceladoEm: null,
        pagamentoAtual: {
          id: pagamentoId,
          pedidoId,
          gateway: input.gateway,
          ambiente: input.ambiente,
          metodo: input.metodoPagamento,
          status: 'CRIADO',
          valor: centavosParaNumero(input.valorTotalPedidoCentavos),
          externalPaymentId: null,
          gatewayStatusRaw: null,
          gatewayStatusDetail: null,
          expiraEm: input.grupoReserva.expiraEm.toISOString(),
          gatewayExpiraEm: null,
          pixCopiaECola: null,
          pixQrCodeBase64: null,
          pixTicketUrl: null,
          cartaoBandeira: input.bandeiraCartao ?? null,
          cartaoUltimosDigitos: input.ultimosDigitosCartao ?? null,
          parcelas: input.parcelas,
          erroSanitizado: null,
          criadoEm: input.agora.toISOString(),
          aprovadoEm: null,
          recusadoEm: null,
        },
      };

      pedidos.set(pedidoId, pedido);
      idempotencyCheckout.set(key, { payloadHash: input.payloadHash, pedidoId });

      return {
        jaExistiaPorIdempotencia: false,
        iniciado: { pedidoId, codigoPedido, pagamentoId, pagamentoIdempotencyKey },
      };
    },

    async registrarResultadoGatewayNoCheckout(params) {
      const pedido = pedidos.get(params.pedidoId)!;
      const comGateway: PedidoDetalhado = {
        ...pedido,
        pagamentoAtual: {
          ...pedido.pagamentoAtual!,
          externalPaymentId: params.resultado.externalPaymentId,
          status: params.resultado.status,
          gatewayStatusRaw: params.resultado.gatewayStatusRaw,
          gatewayStatusDetail: params.resultado.gatewayStatusDetail ?? null,
          pixCopiaECola: params.resultado.pixCopiaECola ?? null,
          pixQrCodeBase64: params.resultado.pixQrCodeBase64 ?? null,
          pixTicketUrl: params.resultado.pixTicketUrl ?? null,
          gatewayExpiraEm: params.resultado.gatewayExpiraEm?.toISOString() ?? null,
          cartaoBandeira: params.resultado.cartaoBandeira ?? pedido.pagamentoAtual!.cartaoBandeira,
          cartaoUltimosDigitos:
            params.resultado.cartaoUltimosDigitos ?? pedido.pagamentoAtual!.cartaoUltimosDigitos,
          erroSanitizado: params.resultado.erroSanitizado ?? null,
        },
      };
      pedidos.set(comGateway.id, comGateway);

      if (params.resultado.status === 'APROVADO') {
        const { pedidoAtualizado, outboxRegistrado } = aprovarPedido(comGateway, params.agora);
        return { pedido: pedidoAtualizado, outboxRegistrado };
      }

      if (params.resultado.status === 'RECUSADO') {
        const recusado = recusarOuExpirarPedido(
          comGateway,
          'RECUSADO',
          params.agora,
          params.resultado.erroSanitizado,
        );
        return { pedido: recusado, outboxRegistrado: false };
      }

      return { pedido: comGateway, outboxRegistrado: false };
    },

    async registrarErroGatewayNoCheckout(params) {
      const pedido = pedidos.get(params.pedidoId);
      if (pedido && params.devolverReservaSeDefinitivo) {
        recusarOuExpirarPedido(pedido, 'RECUSADO', params.agora, params.motivoSanitizado);
      }
    },

    async processarWebhookAtomico(params): Promise<ProcessamentoWebhookResultado> {
      const chaveDeduplicacao = `${params.gateway}:${params.evento.eventoExternoId}`;
      const alvo = Array.from(pedidos.values()).find(
        (p) => p.pagamentoAtual?.externalPaymentId === params.evento.externalPaymentId,
      );

      if (webhooksRecebidos.has(chaveDeduplicacao)) {
        return {
          duplicado: true,
          statusProcessamento: 'IGNORADO_DUPLICADO',
          pedidoId: alvo?.id ?? null,
          pagamentoId: alvo?.pagamentoAtual?.id ?? null,
          statusPedidoAtual: alvo?.status ?? null,
          outboxRegistrado: false,
        };
      }

      webhooksRecebidos.add(chaveDeduplicacao);

      if (!alvo || !alvo.pagamentoAtual) {
        return {
          duplicado: false,
          statusProcessamento: 'PROCESSADO',
          pedidoId: null,
          pagamentoId: null,
          statusPedidoAtual: null,
          outboxRegistrado: false,
        };
      }

      const status = params.consultaAutoritativa.status;
      if (status === 'APROVADO') {
        const { pedidoAtualizado, outboxRegistrado } = aprovarPedido(alvo, params.agora);
        return {
          duplicado: false,
          statusProcessamento: 'PROCESSADO',
          pedidoId: pedidoAtualizado.id,
          pagamentoId: pedidoAtualizado.pagamentoAtual?.id ?? null,
          statusPedidoAtual: pedidoAtualizado.status,
          outboxRegistrado,
        };
      }

      if (status === 'RECUSADO' || status === 'CANCELADO' || status === 'EXPIRADO') {
        const atualizado = recusarOuExpirarPedido(
          alvo,
          status === 'EXPIRADO' ? 'EXPIRADO' : 'RECUSADO',
          params.agora,
          params.consultaAutoritativa.motivoRecusaSanitizado,
        );
        return {
          duplicado: false,
          statusProcessamento: 'PROCESSADO',
          pedidoId: atualizado.id,
          pagamentoId: atualizado.pagamentoAtual?.id ?? null,
          statusPedidoAtual: atualizado.status,
          outboxRegistrado: false,
        };
      }

      if (status === 'ESTORNADO') {
        const estornado: PedidoDetalhado = {
          ...alvo,
          status: 'RECONCILIACAO_ESTORNO',
          reconciliacaoMotivo: params.consultaAutoritativa.motivoRecusaSanitizado ?? 'Estorno sandbox.',
          pagamentoAtual: {
            ...alvo.pagamentoAtual,
            status: 'ESTORNADO',
          },
        };
        pedidos.set(estornado.id, estornado);
        return {
          duplicado: false,
          statusProcessamento: 'PROCESSADO',
          pedidoId: estornado.id,
          pagamentoId: estornado.pagamentoAtual?.id ?? null,
          statusPedidoAtual: estornado.status,
          outboxRegistrado: false,
        };
      }

      return {
        duplicado: false,
        statusProcessamento: 'PROCESSADO',
        pedidoId: alvo.id,
        pagamentoId: alvo.pagamentoAtual.id,
        statusPedidoAtual: alvo.status,
        outboxRegistrado: false,
      };
    },

    async listarPedidosUsuario(usuarioId) {
      return Array.from(pedidos.values()).filter((p) => p.usuarioId === usuarioId);
    },

    async buscarPedidoUsuarioPorIdOuCodigo(usuarioId, filtro) {
      const found = Array.from(pedidos.values()).find((p) =>
        filtro.tipo === 'id' ? p.id === filtro.valor : p.codigoPedido === filtro.valor,
      );
      if (!found) throw new AppError('Pedido não encontrado.', 404);
      if (found.usuarioId !== usuarioId) throw new AppError('Acesso negado.', 403);
      return found;
    },

    async marcarExpiracaoReservaExpirada(pedidoId, _usuarioId, agora) {
      const found = pedidos.get(pedidoId);
      if (!found) throw new AppError('Pedido não encontrado.', 404);
      return recusarOuExpirarPedido(
        found,
        'EXPIRADO',
        agora,
        'Prazo da reserva expirado; estoque devolvido.',
      );
    },

    async expirarPedidosPendentesVencidos(agora = new Date()) {
      let pedidosExpirados = 0;
      let unidadesDevolvidas = 0;
      for (const pedido of pedidos.values()) {
        if (
          pedido.status === 'PENDENTE_PAGAMENTO' &&
          pedido.pagamentoAtual?.expiraEm &&
          new Date(pedido.pagamentoAtual.expiraEm).getTime() <= agora.getTime()
        ) {
          unidadesDevolvidas += devolverEstoqueReserva(pedido.reservaGrupoId, 'EXPIRADA');
          pedidos.set(pedido.id, {
            ...pedido,
            status: 'EXPIRADO',
            canceladoEm: agora.toISOString(),
            pagamentoAtual: {
              ...pedido.pagamentoAtual,
              status: 'EXPIRADO',
            },
          });
          pedidosExpirados += 1;
        }
      }
      return { pedidosExpirados, unidadesDevolvidas };
    },
  };

  return {
    repository,
    estoque,
    reservas,
    pedidos,
    subpedidosPorPedido,
    outboxEventos,
    reservarParaTeste,
  };
}

function buildMultiAtelierItems(): GrupoReservaCheckoutCarregado['itens'] {
  return [
    {
      reservaId: crypto.randomUUID(),
      pecaId: PECA_CARUARU_ID,
      titulo: 'Boneco de Barro Vitalino',
      quantidade: 2,
      precoUnitarioString: '120.00',
      pesoGramas: 600,
      comprimentoCm: 20,
      larguraCm: 15,
      alturaCm: 20,
      isFragil: true,
      fotoPrincipalUrl: null,
      atelieId: ATELIE_CARUARU_ID,
      atelieNome: 'Ateliê Alto do Moura',
      poloCultural: 'Caruaru',
      atelieCepOrigem: '55002000',
      titularUsuarioId: '88888888-8888-4888-8888-888888888888',
      titularNome: 'Mestre João',
      titularEmail: 'joao@origem.pe.br',
      titularWhatsapp: '81988887777',
    },
    {
      reservaId: crypto.randomUUID(),
      pecaId: PECA_TRACUNHAEM_ID,
      titulo: 'Moringa de Cerâmica Tracunhaém',
      quantidade: 1,
      precoUnitarioString: '180.00',
      pesoGramas: 950,
      comprimentoCm: 25,
      larguraCm: 20,
      alturaCm: 28,
      isFragil: true,
      fotoPrincipalUrl: null,
      atelieId: ATELIE_TRACUNHAEM_ID,
      atelieNome: 'Barro de Tracunhaém',
      poloCultural: 'Tracunhaém',
      atelieCepOrigem: '55805000',
      titularUsuarioId: '99999999-9999-4999-8999-999999999999',
      titularNome: 'Mestra Nilda',
      titularEmail: 'nilda@origem.pe.br',
      titularWhatsapp: '81977776666',
    },
  ];
}

async function withAcademicServer(
  service: ReturnType<typeof createCheckoutPagamentoService>,
  fn: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const app = express();
  app.use(
    express.json({
      verify: (req, _res, buf) => {
        (req as Request).rawBody = Buffer.from(buf);
      },
    }),
  );
  app.use('/api/v1/pedidos', createPedidoRoutes({ authProvider: stubAuthProvider, service }));
  app.use(
    '/api/v1/pagamentos',
    createPagamentoRoutes({ authProvider: stubAuthProvider, service }),
  );
  app.use(errorHandler);

  let server: Server | undefined;
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });

  try {
    const addr = server!.address() as { port: number };
    await fn(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve) => server!.close(() => resolve()));
  }
}

const stubOutboxRelay: NotificacaoOutboxRelay = {
  async processarPendentes() {
    return { lidos: 0, publicados: 0, falhas: 0 };
  },
};

describe('HU-10 (Escopo Acadêmico) — Checkout, Frete Stub, Pix/Cartão Sandbox, Webhooks e Subpedidos', () => {
  it('bloqueia local_sandbox e stub_local em NODE_ENV=production e habilita em development/test', () => {
    assert.equal(
      validarConfiguracaoGatewayPagamento({
        NODE_ENV: 'production',
        PAYMENT_GATEWAY: 'local_sandbox',
      }).valido,
      false,
    );
    assert.equal(
      validarConfiguracaoProvedorFrete({
        NODE_ENV: 'production',
        FRETE_PROVIDER: 'stub_local',
      }).valido,
      false,
    );

    const parsedProd = parseEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
      JWT_SECRET: 'segredo_forte_producao_com_mais_de_32_caracteres_1234',
      PIX_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      PAYMENT_GATEWAY: 'local_sandbox',
      FRETE_PROVIDER: 'stub_local',
    });
    assert.equal(parsedProd.success, false);

    const gwDev = createPaymentGatewayFromEnv({
      NODE_ENV: 'development',
      PAYMENT_GATEWAY: 'local_sandbox',
    });
    const freteDev = createFreteProviderFromEnv({
      NODE_ENV: 'development',
      FRETE_PROVIDER: 'stub_local',
    });
    assert.equal(gwDev.nome, 'local_sandbox');
    assert.equal(gwDev.configurado, true);
    assert.equal(freteDev.nome, 'stub_local');
    assert.equal(freteDev.configurado, true);
  });

  it('calcula frete simulado multi-origem, aprova Pix via webhook assinado, deduplica webhook repetido e divide em 2 subpedidos', async () => {
    const state = createStatefulSandboxRepository({
      [PECA_CARUARU_ID]: 5,
      [PECA_TRACUNHAEM_ID]: 1,
    });
    const reservaGrupoId = crypto.randomUUID();
    const expiraEm = new Date(Date.now() + 15 * 60_000);
    state.reservarParaTeste(reservaGrupoId, buildMultiAtelierItems(), expiraEm);

    // Estoque debitado na reserva: 5 -> 3 e 1 -> 0
    assert.equal(state.estoque.get(PECA_CARUARU_ID), 3);
    assert.equal(state.estoque.get(PECA_TRACUNHAEM_ID), 0);

    const gateway = new LocalSandboxPaymentGateway({ webhookSecret: 'segredo-teste-hu10' });
    const service = createCheckoutPagamentoService({
      repository: state.repository,
      freteProvider: new StubFreteProvider(),
      paymentGateway: gateway,
      outboxRelay: stubOutboxRelay,
    });

    await withAcademicServer(service, async (base) => {
      // 1. Cotação multi-origem simulada (2 ateliês distintos)
      const quoteRes = await fetch(`${base}/api/v1/pedidos/cotar-frete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_comprador_sandbox',
        },
        body: JSON.stringify({ reservaGrupoId, cepDestino: '50010-000' }),
      });
      assert.equal(quoteRes.status, 200);
      const quote = (await quoteRes.json()) as {
        valorTotalPecas: number;
        valorTotalFrete: number;
        valorTotalPedido: number;
        fretesPorOrigem: Array<{ atelieId: string; valorBrl: number; prazoEstimadoDias: number }>;
      };
      assert.equal(quote.valorTotalPecas, 420); // 2*120 + 1*180
      assert.equal(quote.fretesPorOrigem.length, 2);
      assert.ok(quote.valorTotalFrete > 0);
      assert.equal(
        Number((quote.valorTotalPecas + quote.valorTotalFrete).toFixed(2)),
        quote.valorTotalPedido,
      );

      // 2. Checkout Pix consolidado + teste de idempotência do checkout
      const checkoutBody = {
        reservaGrupoId,
        metodoPagamento: 'PIX',
        enderecoEntrega: ENDERECO_RECIFE,
      };
      const chk1 = await fetch(`${base}/api/v1/pedidos/checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_comprador_sandbox',
          'Idempotency-Key': 'idem-pix-multi-001',
        },
        body: JSON.stringify(checkoutBody),
      });
      assert.equal(chk1.status, 201);
      const data1 = (await chk1.json()) as { idempotente: boolean; pedido: PedidoDetalhado };
      assert.equal(data1.idempotente, false);
      assert.equal(data1.pedido.status, 'PENDENTE_PAGAMENTO');
      assert.ok(data1.pedido.pagamentoAtual?.pixCopiaECola?.includes('sandbox.academico.origem'));
      assert.ok(data1.pedido.pagamentoAtual?.pixQrCodeBase64?.startsWith('data:image/svg+xml;base64,'));
      assert.equal(data1.pedido.pagamentoAtual?.gatewayExpiraEm, expiraEm.toISOString());

      // Replay idêntico com mesma Idempotency-Key retorna HTTP 200 idempotente sem duplicar pedido
      const chk2 = await fetch(`${base}/api/v1/pedidos/checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_comprador_sandbox',
          'Idempotency-Key': 'idem-pix-multi-001',
        },
        body: JSON.stringify(checkoutBody),
      });
      assert.equal(chk2.status, 200);
      const data2 = (await chk2.json()) as { idempotente: boolean; pedido: PedidoDetalhado };
      assert.equal(data2.idempotente, true);
      assert.equal(data2.pedido.id, data1.pedido.id);

      // 3. Simulação de webhook local assinado (aprovação Pix)
      const wh1 = await fetch(`${base}/api/v1/pagamentos/sandbox/simular-webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_comprador_sandbox',
        },
        body: JSON.stringify({
          pedidoIdOuCodigo: data1.pedido.id,
          evento: 'APROVADO',
          eventoExternoId: 'evt-pix-duplicado-001',
        }),
      });
      assert.equal(wh1.status, 200);
      const whData1 = (await wh1.json()) as {
        simulado: boolean;
        webhook: ProcessamentoWebhookResultado;
        pedido: PedidoDetalhado;
      };
      assert.equal(whData1.simulado, true);
      assert.equal(whData1.webhook.duplicado, false);
      assert.equal(whData1.pedido.status, 'APROVADO');
      assert.equal(whData1.pedido.subpedidosGerados, true);

      // Verifica desmembramento exato em 2 subpedidos (Caruaru + Tracunhaém) e reserva confirmada
      const subpedidos = state.subpedidosPorPedido.get(data1.pedido.id);
      assert.equal(subpedidos?.length, 2);
      assert.equal(state.reservas.get(reservaGrupoId)?.status, 'CONFIRMADA');
      assert.equal(state.outboxEventos.length, 1);

      // 4. Reenvio do MESMO webhook (deduplicação / idempotência TC09)
      const wh2 = await fetch(`${base}/api/v1/pagamentos/sandbox/simular-webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_comprador_sandbox',
        },
        body: JSON.stringify({
          pedidoIdOuCodigo: data1.pedido.id,
          evento: 'APROVADO',
          eventoExternoId: 'evt-pix-duplicado-001',
        }),
      });
      assert.equal(wh2.status, 200);
      const whData2 = (await wh2.json()) as { webhook: ProcessamentoWebhookResultado };
      assert.equal(whData2.webhook.duplicado, true);
      assert.equal(whData2.webhook.statusProcessamento, 'IGNORADO_DUPLICADO');
      assert.equal(state.outboxEventos.length, 1); // Não duplicou evento nem subpedidos

      // Estoque permanece debitado (não houve devolução na aprovação)
      assert.equal(state.estoque.get(PECA_CARUARU_ID), 3);
      assert.equal(state.estoque.get(PECA_TRACUNHAEM_ID), 0);
    });
  });

  it('recusa cartão sandbox e devolve imediatamente todo o estoque reservado à vitrine', async () => {
    const state = createStatefulSandboxRepository({
      [PECA_CARUARU_ID]: 4,
      [PECA_TRACUNHAEM_ID]: 1,
    });
    const reservaGrupoId = crypto.randomUUID();
    state.reservarParaTeste(
      reservaGrupoId,
      buildMultiAtelierItems(),
      new Date(Date.now() + 15 * 60_000),
    );
    assert.equal(state.estoque.get(PECA_CARUARU_ID), 2);
    assert.equal(state.estoque.get(PECA_TRACUNHAEM_ID), 0);

    const service = createCheckoutPagamentoService({
      repository: state.repository,
      freteProvider: new StubFreteProvider(),
      paymentGateway: new LocalSandboxPaymentGateway(),
      outboxRelay: stubOutboxRelay,
    });

    await withAcademicServer(service, async (base) => {
      const res = await fetch(`${base}/api/v1/pedidos/checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_comprador_sandbox',
          'Idempotency-Key': 'idem-cartao-recusado-001',
        },
        body: JSON.stringify({
          reservaGrupoId,
          metodoPagamento: 'CARTAO_CREDITO',
          enderecoEntrega: ENDERECO_RECIFE,
          cartao: {
            token: 'tok_sandbox_recusado_abc12345',
            parcelas: 2,
            bandeira: 'Visa',
            ultimosDigitos: '0000',
          },
        }),
      });
      assert.equal(res.status, 201);
      const data = (await res.json()) as { pedido: PedidoDetalhado };
      assert.equal(data.pedido.status, 'RECUSADO');
      assert.equal(data.pedido.pagamentoAtual?.status, 'RECUSADO');
      assert.equal(data.pedido.subpedidosGerados, false);

      // Estoque devolvido integralmente e reserva cancelada
      assert.equal(state.reservas.get(reservaGrupoId)?.status, 'CANCELADA');
      assert.equal(state.estoque.get(PECA_CARUARU_ID), 4);
      assert.equal(state.estoque.get(PECA_TRACUNHAEM_ID), 1);
    });
  });

  it('aprova cartão sandbox com token válido e confirma pedido consolidado', async () => {
    const state = createStatefulSandboxRepository({
      [PECA_CARUARU_ID]: 2,
      [PECA_TRACUNHAEM_ID]: 1,
    });
    const reservaGrupoId = crypto.randomUUID();
    state.reservarParaTeste(
      reservaGrupoId,
      buildMultiAtelierItems(),
      new Date(Date.now() + 15 * 60_000),
    );

    const service = createCheckoutPagamentoService({
      repository: state.repository,
      freteProvider: new StubFreteProvider(),
      paymentGateway: new LocalSandboxPaymentGateway(),
      outboxRelay: stubOutboxRelay,
    });

    await withAcademicServer(service, async (base) => {
      const res = await fetch(`${base}/api/v1/pedidos/checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_comprador_sandbox',
          'Idempotency-Key': 'idem-cartao-aprovado-001',
        },
        body: JSON.stringify({
          reservaGrupoId,
          metodoPagamento: 'CARTAO_CREDITO',
          enderecoEntrega: ENDERECO_RECIFE,
          cartao: {
            token: 'tok_sandbox_aprovado_xyz98765',
            parcelas: 3,
            bandeira: 'Visa',
            ultimosDigitos: '1111',
          },
        }),
      });
      assert.equal(res.status, 201);
      const data = (await res.json()) as { pedido: PedidoDetalhado };
      assert.equal(data.pedido.status, 'APROVADO');
      assert.equal(data.pedido.subpedidosGerados, true);
      assert.equal(state.subpedidosPorPedido.get(data.pedido.id)?.length, 2);
      assert.equal(state.estoque.get(PECA_CARUARU_ID), 0);
      assert.equal(state.estoque.get(PECA_TRACUNHAEM_ID), 0);
    });
  });

  it('bloqueia checkout com reserva expirada (HTTP 409) e expira pedido Pix vencido devolvendo estoque', async () => {
    const state = createStatefulSandboxRepository({
      [PECA_CARUARU_ID]: 3,
      [PECA_TRACUNHAEM_ID]: 2,
    });

    // Caso A: reserva já expirada antes do checkout -> HTTP 409 + devolução de estoque
    const grupoExpirado = crypto.randomUUID();
    state.reservarParaTeste(
      grupoExpirado,
      buildMultiAtelierItems(),
      new Date(Date.now() - 10_000),
    );
    assert.equal(state.estoque.get(PECA_CARUARU_ID), 1);
    assert.equal(state.estoque.get(PECA_TRACUNHAEM_ID), 1);

    const service = createCheckoutPagamentoService({
      repository: state.repository,
      freteProvider: new StubFreteProvider(),
      paymentGateway: new LocalSandboxPaymentGateway(),
      outboxRelay: stubOutboxRelay,
    });

    await withAcademicServer(service, async (base) => {
      const resExp = await fetch(`${base}/api/v1/pedidos/checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_comprador_sandbox',
          'Idempotency-Key': 'idem-reserva-expirada-001',
        },
        body: JSON.stringify({
          reservaGrupoId: grupoExpirado,
          metodoPagamento: 'PIX',
          enderecoEntrega: ENDERECO_RECIFE,
        }),
      });
      assert.equal(resExp.status, 409);
      assert.equal(state.estoque.get(PECA_CARUARU_ID), 3);
      assert.equal(state.estoque.get(PECA_TRACUNHAEM_ID), 2);

      // Caso B: Pix gerado e depois expirado via rotina/consulta -> devolve estoque
      const grupoCurto = crypto.randomUUID();
      state.reservarParaTeste(
        grupoCurto,
        buildMultiAtelierItems(),
        new Date(Date.now() + 2500),
      );
      const chk = await fetch(`${base}/api/v1/pedidos/checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_comprador_sandbox',
          'Idempotency-Key': 'idem-pix-expirar-002',
        },
        body: JSON.stringify({
          reservaGrupoId: grupoCurto,
          metodoPagamento: 'PIX',
          enderecoEntrega: ENDERECO_RECIFE,
        }),
      });
      assert.equal(chk.status, 201);
      const created = (await chk.json()) as { pedido: PedidoDetalhado };
      assert.equal(state.estoque.get(PECA_CARUARU_ID), 1);

      const expiracao = await state.repository.expirarPedidosPendentesVencidos(
        new Date(Date.now() + 10_000),
      );
      assert.equal(expiracao.pedidosExpirados, 1);
      assert.equal(expiracao.unidadesDevolvidas, 3);
      assert.equal(state.pedidos.get(created.pedido.id)?.status, 'EXPIRADO');
      assert.equal(state.estoque.get(PECA_CARUARU_ID), 3);
      assert.equal(state.estoque.get(PECA_TRACUNHAEM_ID), 2);
    });
  });

  it('rejeita webhook local_sandbox com assinatura HMAC inválida (HTTP 401)', async () => {
    const state = createStatefulSandboxRepository({ [PECA_CARUARU_ID]: 2 });
    const gateway = new LocalSandboxPaymentGateway({ webhookSecret: 'segredo-correto' });
    const service = createCheckoutPagamentoService({
      repository: state.repository,
      freteProvider: new StubFreteProvider(),
      paymentGateway: gateway,
      outboxRelay: stubOutboxRelay,
    });

    await withAcademicServer(service, async (base) => {
      const res = await fetch(`${base}/api/v1/pagamentos/webhook/local_sandbox`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-origem-signature': 'sha256=assinatura_invalida',
        },
        body: JSON.stringify({
          eventoExternoId: 'evt-invalido-01',
          externalPaymentId: 'sbx_pix_fake',
          status: 'APROVADO',
        }),
      });
      assert.equal(res.status, 401);
    });
  });
});
