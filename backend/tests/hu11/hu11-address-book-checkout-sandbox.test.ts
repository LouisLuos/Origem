import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { Server } from 'node:http';
import { describe, it } from 'node:test';
import express, { type Request } from 'express';
import { LocalSandboxPaymentGateway } from '../../src/integrations/localSandbox.gateway.js';
import { StubFreteProvider } from '../../src/integrations/stubFrete.provider.js';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import type { AuthIdentityProvider } from '../../src/repositories/contracts/auth.contracts.js';
import type {
  EnderecoComprador,
  EnderecoCompradorRepository,
} from '../../src/repositories/contracts/hu11.contracts.js';
import type { NotificacaoOutboxRelay } from '../../src/repositories/contracts/notificacaoOutbox.contracts.js';
import type {
  PedidoDetalhado,
  StatusPedidoDominio,
} from '../../src/repositories/contracts/pedidosPagamentos.contracts.js';
import type { PrismaPedidoPagamentoRepository } from '../../src/repositories/prismaPedidoPagamento.repository.js';
import type { GrupoReservaCheckoutCarregado } from '../../src/repositories/prismaReserva.repository.js';
import { createEnderecoRoutes } from '../../src/routes/endereco.routes.js';
import { createPagamentoRoutes } from '../../src/routes/pagamento.routes.js';
import { createPedidoRoutes } from '../../src/routes/pedido.routes.js';
import { createCheckoutPagamentoService } from '../../src/services/checkoutPagamento.service.js';
import { createEnderecoCompradorService } from '../../src/services/enderecoComprador.service.js';
import {
  construirSubpedidosParaPedido,
  type SubpedidoPlanejado,
} from '../../src/services/subpedidoDesmembramento.service.js';
import { AppError } from '../../src/utils/AppError.js';
import { centavosParaNumero } from '../../src/utils/dinheiro.util.js';

const COMPRADOR_A_ID = '11111111-1111-4111-8111-111111111111';
const COMPRADOR_B_ID = '22222222-2222-4222-8222-222222222222';
const ATELIE_CARUARU_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ATELIE_TRACUNHAEM_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PECA_CARUARU_ID = '66666666-6666-4666-8666-666666666666';
const PECA_TRACUNHAEM_ID = '77777777-7777-4777-8777-777777777777';

const stubAuthProvider: AuthIdentityProvider = {
  async verify(credentials) {
    if (credentials.bearerToken === 'tok_comprador_a_sandbox') {
      return {
        status: 'AUTHENTICATED',
        identity: { userId: COMPRADOR_A_ID, email: 'maria@origem.pe.br' },
      };
    }
    if (credentials.bearerToken === 'tok_comprador_b_sandbox') {
      return {
        status: 'AUTHENTICATED',
        identity: { userId: COMPRADOR_B_ID, email: 'joao@origem.pe.br' },
      };
    }
    return { status: 'UNAUTHENTICATED', reason: 'Token ausente ou inválido.' };
  },
};

function ordenarEnderecos(itens: EnderecoComprador[]): EnderecoComprador[] {
  return [...itens].sort((a, b) => {
    if (a.principal !== b.principal) return a.principal ? -1 : 1;
    return a.criadoEm.localeCompare(b.criadoEm);
  });
}

/**
 * Repositório STUB em memória (escopo acadêmico) do Livro de Endereços (HU-11).
 * Simula unicidade de endereço principal, limite de 5 endereços e isolamento estrito por comprador.
 */
function createStatefulAddressBookStubRepository(): EnderecoCompradorRepository {
  const porUsuario = new Map<string, EnderecoComprador[]>();
  const lista = (usuarioId: string) => porUsuario.get(usuarioId) ?? [];
  let seq = 0;

  return {
    async listarPorUsuario(usuarioId) {
      return ordenarEnderecos(lista(usuarioId));
    },
    async buscarPorId(usuarioId, enderecoId) {
      return lista(usuarioId).find((e) => e.id === enderecoId) ?? null;
    },
    async criarRespeitandoLimite(usuarioId, dados, limite) {
      const atuais = lista(usuarioId);
      if (atuais.length >= limite) return { status: 'LIMITE_ATINGIDO' };
      const definirPrincipal = atuais.length === 0 || dados.principal === true;
      const base = definirPrincipal
        ? atuais.map((e) => ({ ...e, principal: false }))
        : [...atuais];
      seq += 1;
      const { principal: _ignored, ...rest } = dados;
      const endereco: EnderecoComprador = {
        ...rest,
        id: crypto.randomUUID(),
        principal: definirPrincipal,
        criadoEm: new Date(Date.UTC(2026, 11, 2, 12, 0, seq)).toISOString(),
      };
      porUsuario.set(usuarioId, [...base, endereco]);
      return { status: 'CRIADO', endereco };
    },
    async atualizar(usuarioId, enderecoId, dados) {
      const atuais = lista(usuarioId);
      const atual = atuais.find((e) => e.id === enderecoId);
      if (!atual) return null;

      const { principal, ...rest } = dados;
      let proximos = atuais.map((e) => (e.id === enderecoId ? { ...e, ...rest } : e));
      if (principal === true) {
        proximos = proximos.map((e) => ({ ...e, principal: e.id === enderecoId }));
      } else if (principal === false && atual.principal && proximos.length > 1) {
        const substituto = ordenarEnderecos(proximos.filter((e) => e.id !== enderecoId))[0];
        proximos = proximos.map((e) => ({
          ...e,
          principal: substituto ? e.id === substituto.id : e.id === enderecoId,
        }));
      }
      porUsuario.set(usuarioId, proximos);
      return proximos.find((e) => e.id === enderecoId) ?? null;
    },
    async definirPrincipal(usuarioId, enderecoId) {
      const atuais = lista(usuarioId);
      if (!atuais.some((e) => e.id === enderecoId)) return null;
      const proximos = atuais.map((e) => ({ ...e, principal: e.id === enderecoId }));
      porUsuario.set(usuarioId, proximos);
      return proximos.find((e) => e.id === enderecoId) ?? null;
    },
    async remover(usuarioId, enderecoId) {
      const antes = lista(usuarioId);
      const alvo = antes.find((e) => e.id === enderecoId);
      if (!alvo) return false;
      let restantes = antes.filter((e) => e.id !== enderecoId);
      if (alvo.principal && restantes.length > 0) {
        const proximo = ordenarEnderecos(restantes)[0]!;
        restantes = restantes.map((e) => ({ ...e, principal: e.id === proximo.id }));
      }
      porUsuario.set(usuarioId, restantes);
      return true;
    },
  };
}

/**
 * Repositório STUB em memória (escopo acadêmico) para integração Checkout (HU-10) + Endereços (HU-11).
 * Preserva snapshot imutável do endereço no pedido mesmo após remoção no Address Book.
 */
function createStatefulCheckoutStubRepository() {
  const reservas = new Map<
    string,
    { grupo: GrupoReservaCheckoutCarregado; status: 'ATIVA' | 'CONFIRMADA' | 'CANCELADA' | 'EXPIRADA' }
  >();
  const pedidos = new Map<string, PedidoDetalhado>();
  const enderecoIdPorPedido = new Map<string, string | null>();
  const idempotencyMap = new Map<string, { payloadHash: string; pedidoId: string }>();
  const subpedidosPorPedido = new Map<string, readonly SubpedidoPlanejado[]>();

  function criarReservaMultiOrigem(grupoId: string, usuarioId: string): void {
    reservas.set(grupoId, {
      status: 'ATIVA',
      grupo: {
        grupoId,
        usuarioId,
        expiraEm: new Date(Date.now() + 15 * 60 * 1000),
        comprador: {
          usuarioId,
          nome: 'Maria Artesanato',
          email: 'maria@origem.pe.br',
          cpfCnpj: '52998224725',
          telefoneWhatsapp: '81999998888',
        },
        itens: [
          {
            reservaId: crypto.randomUUID(),
            pecaId: PECA_CARUARU_ID,
            titulo: 'Boneco de Barro Vitalino',
            quantidade: 1,
            precoUnitarioString: '150.00',
            pesoGramas: 900,
            comprimentoCm: 20,
            larguraCm: 15,
            alturaCm: 25,
            isFragil: true,
            fotoPrincipalUrl: null,
            atelieId: ATELIE_CARUARU_ID,
            atelieNome: 'Ateliê Alto do Moura',
            poloCultural: 'Caruaru',
            atelieCepOrigem: '55040000',
          },
          {
            reservaId: crypto.randomUUID(),
            pecaId: PECA_TRACUNHAEM_ID,
            titulo: 'Jarra de Cerâmica Utilitária',
            quantidade: 1,
            precoUnitarioString: '120.00',
            pesoGramas: 1200,
            comprimentoCm: 24,
            larguraCm: 18,
            alturaCm: 28,
            isFragil: true,
            fotoPrincipalUrl: null,
            atelieId: ATELIE_TRACUNHAEM_ID,
            atelieNome: 'Oficina de Tracunhaém',
            poloCultural: 'Tracunhaém',
            atelieCepOrigem: '55805000',
          },
        ],
      },
    });
  }

  const repository: PrismaPedidoPagamentoRepository = {
    async carregarGrupoReservaAtiva(grupoId, usuarioId, agora) {
      const registro = reservas.get(grupoId);
      if (!registro) throw new AppError('Grupo de reserva não encontrado.', 404);
      if (registro.grupo.usuarioId !== usuarioId) {
        throw new AppError('Você não tem permissão para utilizar esta reserva.', 403);
      }
      if (registro.status !== 'ATIVA' || registro.grupo.expiraEm <= agora) {
        throw new AppError('Reserva expirada.', 409, 'RESERVA_EXPIRADA');
      }
      return registro.grupo;
    },

    async buscarPorIdempotencyKey(usuarioId, idempotencyKey) {
      const entry = idempotencyMap.get(`${usuarioId}:${idempotencyKey}`);
      if (!entry) return null;
      const pedido = pedidos.get(entry.pedidoId);
      if (!pedido) return null;
      return { payloadHash: entry.payloadHash, pedido };
    },

    async iniciarPedidoEPagamentoAntesGateway(input) {
      const key = `${input.usuarioId}:${input.idempotencyKey}`;
      const existente = idempotencyMap.get(key);
      if (existente) {
        return {
          jaExistiaPorIdempotencia: true,
          payloadHash: existente.payloadHash,
          pedido: pedidos.get(existente.pedidoId)!,
        };
      }

      const pedidoId = crypto.randomUUID();
      const pagamentoId = crypto.randomUUID();
      const codigoPedido = `OR-${Date.now().toString().slice(-6)}`;
      const agoraIso = input.agora.toISOString();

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
        // Snapshot imutável copiado por valor (preserva histórico mesmo se o endereço for removido)
        enderecoEntrega: { ...input.enderecoEntrega },
        fretesPorOrigem: input.fretesPorOrigem,
        itens: input.itensSnapshot,
        subpedidosGerados: false,
        reconciliacaoMotivo: null,
        criadoEm: agoraIso,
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
          criadoEm: agoraIso,
          aprovadoEm: null,
          recusadoEm: null,
        },
      };

      pedidos.set(pedidoId, pedido);
      enderecoIdPorPedido.set(pedidoId, input.enderecoEntregaId ?? null);
      idempotencyMap.set(key, { payloadHash: input.payloadHash, pedidoId });

      return {
        jaExistiaPorIdempotencia: false,
        iniciado: {
          pedidoId,
          codigoPedido,
          pagamentoId,
          pagamentoIdempotencyKey: `pgto_${pedidoId}_1`,
        },
      };
    },

    async registrarResultadoGatewayNoCheckout(params) {
      const atual = pedidos.get(params.pedidoId)!;
      const agoraIso = params.agora.toISOString();
      const res = params.resultado;
      let statusPedido: StatusPedidoDominio = atual.status;
      let subpedidosGerados = atual.subpedidosGerados;

      if (res.status === 'APROVADO') {
        statusPedido = 'APROVADO';
        const reserva = reservas.get(atual.reservaGrupoId);
        if (reserva) reserva.status = 'CONFIRMADA';
        subpedidosPorPedido.set(
          atual.id,
          construirSubpedidosParaPedido({
            itensSnapshot: atual.itens,
            fretesPorOrigem: atual.fretesPorOrigem,
            aprovadoEm: params.agora,
          }),
        );
        subpedidosGerados = true;
      } else if (res.status === 'RECUSADO') {
        statusPedido = 'RECUSADO';
      }

      const atualizado: PedidoDetalhado = {
        ...atual,
        status: statusPedido,
        subpedidosGerados,
        pagoEm: statusPedido === 'APROVADO' ? agoraIso : atual.pagoEm,
        pagamentoAtual: {
          ...atual.pagamentoAtual!,
          status: res.status,
          externalPaymentId: res.externalPaymentId ?? null,
          gatewayStatusRaw: res.gatewayStatusRaw ?? null,
          gatewayStatusDetail: res.gatewayStatusDetail ?? null,
          gatewayExpiraEm: res.gatewayExpiraEm?.toISOString() ?? null,
          pixCopiaECola: res.pixCopiaECola ?? null,
          pixQrCodeBase64: res.pixQrCodeBase64 ?? null,
          pixTicketUrl: res.pixTicketUrl ?? null,
          cartaoBandeira: res.cartaoBandeira ?? atual.pagamentoAtual!.cartaoBandeira,
          cartaoUltimosDigitos:
            res.cartaoUltimosDigitos ?? atual.pagamentoAtual!.cartaoUltimosDigitos,
          erroSanitizado: res.erroSanitizado ?? null,
          aprovadoEm: res.status === 'APROVADO' ? agoraIso : null,
          recusadoEm: res.status === 'RECUSADO' ? agoraIso : null,
        },
      };
      pedidos.set(atual.id, atualizado);
      return { pedido: atualizado, outboxRegistrado: statusPedido === 'APROVADO' };
    },

    async registrarErroGatewayNoCheckout() {
      // Não disparado neste teste de sucesso/validação.
    },

    async listarPedidosDoUsuario(usuarioId) {
      return [...pedidos.values()].filter((p) => p.usuarioId === usuarioId);
    },

    async buscarPedidoUsuarioPorIdOuCodigo(usuarioId, filtro) {
      const encontrado = [...pedidos.values()].find((p) =>
        filtro.tipo === 'id' ? p.id === filtro.valor : p.codigoPedido === filtro.valor,
      );
      if (!encontrado) throw new AppError('Pedido não encontrado.', 404);
      if (encontrado.usuarioId !== usuarioId) {
        throw new AppError('Você não tem permissão para visualizar este pedido.', 403);
      }
      return encontrado;
    },

    async processarWebhookAtomico() {
      throw new Error('Não utilizado neste teste.');
    },
    async listarPedidosPendentesExpirados() {
      return [];
    },
    async expirarPedidoPendenteAtomico() {
      return { expirado: false, statusPedidoAtual: 'PENDENTE_PAGAMENTO' };
    },
    async buscarPagamentosPendentesParaReconciliacao() {
      return [];
    },
  };

  return {
    repository,
    criarReservaMultiOrigem,
    getEnderecoIdVinculado: (pedidoId: string) => enderecoIdPorPedido.get(pedidoId) ?? null,
    getSubpedidos: (pedidoId: string) => subpedidosPorPedido.get(pedidoId) ?? [],
  };
}

async function montarAppIntegradoHu11() {
  const addressBookRepo = createStatefulAddressBookStubRepository();
  const addressBookService = createEnderecoCompradorService(addressBookRepo);
  const checkoutState = createStatefulCheckoutStubRepository();
  const stubFrete = new StubFreteProvider();
  const sandboxGateway = new LocalSandboxPaymentGateway('segredo-hu11-sandbox');
  const noopOutboxRelay: NotificacaoOutboxRelay = {
    async processarPendentes() {
      return { processados: 0, enviados: 0, falhas: 0 };
    },
  };

  const checkoutService = createCheckoutPagamentoService({
    repository: checkoutState.repository,
    enderecoRepository: addressBookRepo,
    freteProvider: stubFrete,
    paymentGateway: sandboxGateway,
    gatewaysPorNome: new Map([[sandboxGateway.nome, sandboxGateway]]),
    outboxRelay: noopOutboxRelay,
  });

  const app = express();
  app.use(
    express.json({
      verify: (req, _res, buf) => {
        (req as Request).rawBody = Buffer.from(buf);
      },
    }),
  );
  app.use(
    '/api/v1/enderecos',
    createEnderecoRoutes({ authProvider: stubAuthProvider, service: addressBookService }),
  );
  app.use(
    '/api/v1/pedidos',
    createPedidoRoutes({ authProvider: stubAuthProvider, service: checkoutService }),
  );
  app.use(
    '/api/v1/pagamentos',
    createPagamentoRoutes({ authProvider: stubAuthProvider, service: checkoutService }),
  );
  app.use(errorHandler);

  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Falha ao iniciar servidor de teste HU-11.');

  return {
    baseUrl: `http://127.0.0.1:${addr.port}/api/v1`,
    checkoutState,
    fechar: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe('HU-11 (Escopo Acadêmico) · Livro de Endereços integrado ao Checkout, Frete Multi-Origem e Isolamento', () => {
  it('gerencia endereços (criar, editar, principal, remover), bloqueia acesso de terceiro, recalcula frete multi-origem ao trocar endereço e preserva snapshot histórico no pedido', async () => {
    const env = await montarAppIntegradoHu11();
    try {
      const headersA = {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_comprador_a_sandbox',
      };
      const headersB = {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_comprador_b_sandbox',
      };

      // 1. Comprador A cadastra endereço 1 (Recife/PE) -> automaticamente vira principal
      const resEnd1 = await fetch(`${env.baseUrl}/enderecos`, {
        method: 'POST',
        headers: headersA,
        body: JSON.stringify({
          cep: '50030-230',
          logradouro: 'Rua da Aurora',
          numero: '100',
          bairro: 'Boa Vista',
          cidade: 'Recife',
          uf: 'pe',
        }),
      });
      assert.equal(resEnd1.status, 201);
      const endRecife = (await resEnd1.json()) as EnderecoComprador;
      assert.equal(endRecife.principal, true);
      assert.equal(endRecife.cep, '50030230');
      assert.equal(endRecife.uf, 'PE');

      // 2. Comprador A cadastra endereço 2 (São Paulo/SP) -> inicialmente não principal
      const resEnd2 = await fetch(`${env.baseUrl}/enderecos`, {
        method: 'POST',
        headers: headersA,
        body: JSON.stringify({
          cep: '01310-100',
          logradouro: 'Avenida Paulista',
          numero: '1500',
          complemento: 'Conjunto 82',
          bairro: 'Bela Vista',
          cidade: 'São Paulo',
          uf: 'SP',
        }),
      });
      assert.equal(resEnd2.status, 201);
      const endSp = (await resEnd2.json()) as EnderecoComprador;
      assert.equal(endSp.principal, false);

      // 3. Edição de endereço do próprio comprador A
      const resEdit = await fetch(`${env.baseUrl}/enderecos/${endSp.id}`, {
        method: 'PATCH',
        headers: headersA,
        body: JSON.stringify({
          cep: '01310-100',
          logradouro: 'Avenida Paulista',
          numero: '1555',
          complemento: 'Conjunto 82',
          bairro: 'Bela Vista',
          cidade: 'São Paulo',
          uf: 'SP',
        }),
      });
      assert.equal(resEdit.status, 200);
      const endSpEditado = (await resEdit.json()) as EnderecoComprador;
      assert.equal(endSpEditado.numero, '1555');

      // 4. Definir endereço 2 como principal via PATCH /enderecos/:id/principal
      const resPrincipal = await fetch(`${env.baseUrl}/enderecos/${endSp.id}/principal`, {
        method: 'PATCH',
        headers: headersA,
      });
      assert.equal(resPrincipal.status, 200);
      assert.equal(((await resPrincipal.json()) as EnderecoComprador).principal, true);

      const resListaA = await fetch(`${env.baseUrl}/enderecos`, { headers: headersA });
      assert.equal(resListaA.status, 200);
      const { dados: listaA } = (await resListaA.json()) as { dados: EnderecoComprador[] };
      assert.equal(listaA[0]?.id, endSp.id);
      assert.equal(listaA[0]?.principal, true);
      assert.equal(listaA[1]?.id, endRecife.id);
      assert.equal(listaA[1]?.principal, false);

      // 5. Proteção de titularidade: Comprador B não pode acessar, editar, definir principal, remover nem usar endereço de A
      const grupoB = crypto.randomUUID();
      env.checkoutState.criarReservaMultiOrigem(grupoB, COMPRADOR_B_ID);

      const [bEdit, bPrincipal, bDelete, bCotar, bCheckout] = await Promise.all([
        fetch(`${env.baseUrl}/enderecos/${endRecife.id}`, {
          method: 'PATCH',
          headers: headersB,
          body: JSON.stringify({
            cep: '50030230',
            logradouro: 'Rua Invasora',
            numero: '1',
            bairro: 'Centro',
            cidade: 'Recife',
            uf: 'PE',
          }),
        }),
        fetch(`${env.baseUrl}/enderecos/${endRecife.id}/principal`, {
          method: 'PATCH',
          headers: headersB,
        }),
        fetch(`${env.baseUrl}/enderecos/${endRecife.id}`, {
          method: 'DELETE',
          headers: headersB,
        }),
        fetch(`${env.baseUrl}/pedidos/cotar-frete`, {
          method: 'POST',
          headers: headersB,
          body: JSON.stringify({ reservaGrupoId: grupoB, enderecoEntregaId: endRecife.id }),
        }),
        fetch(`${env.baseUrl}/pedidos/checkout`, {
          method: 'POST',
          headers: { ...headersB, 'Idempotency-Key': 'idem-invasao-hu11' },
          body: JSON.stringify({
            reservaGrupoId: grupoB,
            metodoPagamento: 'CARTAO_CREDITO',
            enderecoEntregaId: endRecife.id,
            enderecoEntrega: {
              nomeDestinatario: 'João Terceiro',
              email: 'joao@origem.pe.br',
              telefone: '81988887777',
              cep: '50030230',
              logradouro: 'Rua da Aurora',
              numero: '100',
              bairro: 'Boa Vista',
              cidade: 'Recife',
              uf: 'PE',
            },
            cartao: {
              token: 'tok_sandbox_aprovado_invasor',
              parcelas: 1,
              bandeira: 'Visa',
              ultimosDigitos: '1111',
            },
          }),
        }),
      ]);
      assert.deepEqual(
        [bEdit.status, bPrincipal.status, bDelete.status, bCotar.status, bCheckout.status],
        [404, 404, 404, 404, 404],
      );

      // 6. Tratamento de endereço inexistente (404) e inválido (422) na cotação de frete
      const grupoA = crypto.randomUUID();
      env.checkoutState.criarReservaMultiOrigem(grupoA, COMPRADOR_A_ID);

      const resInexistente = await fetch(`${env.baseUrl}/pedidos/cotar-frete`, {
        method: 'POST',
        headers: headersA,
        body: JSON.stringify({
          reservaGrupoId: grupoA,
          enderecoEntregaId: '99999999-9999-4999-8999-999999999999',
        }),
      });
      assert.equal(resInexistente.status, 404);

      const resInvalido = await fetch(`${env.baseUrl}/pedidos/cotar-frete`, {
        method: 'POST',
        headers: headersA,
        body: JSON.stringify({ reservaGrupoId: grupoA }),
      });
      assert.equal(resInvalido.status, 400);

      // 7. Seleciona endereço 1 (Recife/PE) no checkout e calcula frete multi-origem (2 ateliês)
      const resCotRecife = await fetch(`${env.baseUrl}/pedidos/cotar-frete`, {
        method: 'POST',
        headers: headersA,
        body: JSON.stringify({
          reservaGrupoId: grupoA,
          enderecoEntregaId: endRecife.id,
        }),
      });
      assert.equal(resCotRecife.status, 200);
      const cotRecife = (await resCotRecife.json()) as {
        cepDestino: string;
        enderecoEntregaId: string;
        valorTotalPecas: number;
        valorTotalFrete: number;
        valorTotalPedido: number;
        fretesPorOrigem: Array<{ atelieId: string; valorBrl: number; prazoEstimadoDias: number }>;
      };
      assert.equal(cotRecife.cepDestino, '50030230');
      assert.equal(cotRecife.enderecoEntregaId, endRecife.id);
      assert.equal(cotRecife.valorTotalPecas, 270);
      assert.equal(cotRecife.fretesPorOrigem.length, 2);

      // 8. Antes de finalizar, troca para endereço 2 (São Paulo/SP) e valida recálculo por origem
      const resCotSp = await fetch(`${env.baseUrl}/pedidos/cotar-frete`, {
        method: 'POST',
        headers: headersA,
        body: JSON.stringify({
          reservaGrupoId: grupoA,
          enderecoEntregaId: endSp.id,
        }),
      });
      assert.equal(resCotSp.status, 200);
      const cotSp = (await resCotSp.json()) as typeof cotRecife;
      assert.equal(cotSp.cepDestino, '01310100');
      assert.equal(cotSp.enderecoEntregaId, endSp.id);
      assert.equal(cotSp.fretesPorOrigem.length, 2);
      assert.ok(cotSp.valorTotalFrete > cotRecife.valorTotalFrete);
      assert.ok(cotSp.valorTotalPedido > cotRecife.valorTotalPedido);

      // 9. Finaliza o pedido usando o endereço selecionado (São Paulo/SP) via cartão sandbox
      const resCheckout = await fetch(`${env.baseUrl}/pedidos/checkout`, {
        method: 'POST',
        headers: { ...headersA, 'Idempotency-Key': 'idem-hu11-checkout-sp' },
        body: JSON.stringify({
          reservaGrupoId: grupoA,
          metodoPagamento: 'CARTAO_CREDITO',
          enderecoEntregaId: endSp.id,
          enderecoEntrega: {
            nomeDestinatario: 'Maria Artesanato',
            email: 'maria@origem.pe.br',
            telefone: '81999998888',
            // Mesmo se o cliente enviasse CEP antigo, o servidor resolve pelo endereço salvo vinculado
            cep: '50030230',
            logradouro: 'Ignorado',
            numero: '0',
            bairro: 'Ignorado',
            cidade: 'Ignorado',
            uf: 'PE',
          },
          cartao: {
            token: 'tok_sandbox_aprovado_hu11',
            parcelas: 1,
            bandeira: 'Visa',
            ultimosDigitos: '1111',
          },
        }),
      });
      assert.equal(resCheckout.status, 201);
      const { pedido } = (await resCheckout.json()) as { pedido: PedidoDetalhado };
      assert.equal(pedido.status, 'APROVADO');
      assert.equal(pedido.valorTotalFrete, cotSp.valorTotalFrete);
      assert.equal(pedido.valorTotalPedido, cotSp.valorTotalPedido);
      assert.equal(pedido.enderecoEntrega.cep, '01310100');
      assert.equal(pedido.enderecoEntrega.logradouro, 'Avenida Paulista');
      assert.equal(pedido.enderecoEntrega.numero, '1555');
      assert.equal(pedido.enderecoEntrega.cidade, 'São Paulo');
      assert.equal(pedido.enderecoEntrega.uf, 'SP');
      assert.equal(env.checkoutState.getEnderecoIdVinculado(pedido.id), endSp.id);
      assert.equal(env.checkoutState.getSubpedidos(pedido.id).length, 2);

      // 10. Cenário 2 (HU-11): remove endereço 2 do livro de endereços após compra ->
      //     (a) endereço 1 volta a ser principal automaticamente;
      //     (b) pedido histórico mantém snapshot intacto de São Paulo!
      const resRemoverSp = await fetch(`${env.baseUrl}/enderecos/${endSp.id}`, {
        method: 'DELETE',
        headers: headersA,
      });
      assert.equal(resRemoverSp.status, 204);

      const resListaAposDelete = await fetch(`${env.baseUrl}/enderecos`, { headers: headersA });
      const { dados: listaAposDelete } = (await resListaAposDelete.json()) as {
        dados: EnderecoComprador[];
      };
      assert.equal(listaAposDelete.length, 1);
      assert.equal(listaAposDelete[0]?.id, endRecife.id);
      assert.equal(listaAposDelete[0]?.principal, true);

      const resPedidoHistorico = await fetch(`${env.baseUrl}/pedidos/${pedido.id}`, {
        headers: headersA,
      });
      assert.equal(resPedidoHistorico.status, 200);
      const { pedido: historico } = (await resPedidoHistorico.json()) as {
        pedido: PedidoDetalhado;
      };
      assert.equal(historico.enderecoEntrega.cep, '01310100');
      assert.equal(historico.enderecoEntrega.logradouro, 'Avenida Paulista');
      assert.equal(historico.enderecoEntrega.numero, '1555');
      assert.equal(historico.enderecoEntrega.cidade, 'São Paulo');
      assert.equal(historico.enderecoEntrega.uf, 'SP');
    } finally {
      await env.fechar();
    }
  });
});
