import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { describe, it } from 'node:test';
import express from 'express';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import type { AuthIdentityProvider } from '../../src/repositories/contracts/auth.contracts.js';
import type { AtelieAutorizacaoRepository } from '../../src/repositories/contracts/hu03.contracts.js';
import {
  SUBPEDIDO_ERROR_CODES,
  type SubpedidoDetalhado,
  type SubpedidoRepository,
} from '../../src/repositories/contracts/subpedidos.contracts.js';
import { createSubpedidoRoutes, SUBPEDIDOS_ROUTE_PATH } from '../../src/routes/subpedido.routes.js';
import { createSubpedidoEtiquetaService } from '../../src/services/subpedidoEtiqueta.service.js';
import type { SecurityAuditService } from '../../src/utils/securityAudit.util.js';

const ATELIE_FRAGIL_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SUBPEDIDO_FRAGIL_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const authProviderFake: AuthIdentityProvider = {
  async verify(credentials) {
    if (credentials.bearerToken === 'token-titular') {
      return {
        status: 'AUTHENTICATED',
        identity: { userId: 'user-titular', roles: ['ARTESAO'] },
      };
    }
    if (credentials.bearerToken === 'token-curador') {
      return {
        status: 'AUTHENTICATED',
        identity: { userId: 'user-curador', roles: ['CURADOR'] },
      };
    }
    if (credentials.bearerToken === 'token-invasor') {
      return {
        status: 'AUTHENTICATED',
        identity: { userId: 'user-invasor', roles: ['COMPRADOR'] },
      };
    }
    return { status: 'UNAUTHENTICATED', reason: 'Token inválido.' };
  },
};

const autorizacaoFake: AtelieAutorizacaoRepository = {
  async findRelacionamentoUsuarioAtelie(usuarioId, atelieId) {
    if (atelieId !== ATELIE_FRAGIL_ID) return null;
    if (usuarioId === 'user-titular') {
      return {
        atelieId,
        statusAtelie: 'ATIVO',
        ehTitular: true,
        ehCuradorVinculado: false,
      };
    }
    if (usuarioId === 'user-curador') {
      return {
        atelieId,
        statusAtelie: 'ATIVO',
        ehTitular: false,
        ehCuradorVinculado: true,
      };
    }
    return null;
  },
  async listRelacionamentosPorUsuario() {
    return [];
  },
};

const auditNoop: SecurityAuditService = {
  async recordAuthorizationDenial() {
    // noop nos testes de rota
  },
};

function criarSubpedidoFragil(): SubpedidoDetalhado {
  return {
    id: SUBPEDIDO_FRAGIL_ID,
    pedidoId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    codigoPedido: 'ORG-2026-TC11',
    atelieId: ATELIE_FRAGIL_ID,
    atelieNome: 'Ateliê Barro Vivo',
    valorPecasSubpedido: 340,
    valorFreteSubpedido: 28,
    valorTotalSubpedido: 368,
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
    enderecoEntrega: {
      nomeDestinatario: 'Maria Silva',
      cep: '50030230',
      logradouro: 'Av. Rio Branco',
      numero: '50',
      bairro: 'Recife',
      cidade: 'Recife',
      uf: 'PE',
    },
    itens: [
      {
        id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        subpedidoId: SUBPEDIDO_FRAGIL_ID,
        pecaId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
        tituloHistorico: 'Escultura Cerâmica Frágil',
        quantidade: 1,
        isFragilHistorico: true,
        precoUnitarioHistorico: 340,
        comissaoPlataformaHistorica: 34,
      },
    ],
  };
}

function criarRepoFake(): SubpedidoRepository {
  let sub = criarSubpedidoFragil();
  return {
    async listarPorAtelie(atelieId) {
      return atelieId === sub.atelieId ? [sub] : [];
    },
    async buscarPorIdENoAtelie(subpedidoId, atelieId) {
      return subpedidoId === sub.id && atelieId === sub.atelieId ? sub : null;
    },
    async registrarAceiteGuiaFragil({ subpedidoId, atelieId, usuarioId, aceitoEm }) {
      if (subpedidoId !== sub.id || atelieId !== sub.atelieId) return null;
      sub = {
        ...sub,
        guiaFragilAceito: true,
        guiaFragilAceitoEm: aceitoEm.toISOString(),
        guiaFragilAceitoPorUsuarioId: usuarioId,
      };
      return sub;
    },
    async registrarEmissaoEtiqueta({ subpedidoId, atelieId, etiquetaCodigo, valorSeguroDecimal, emitidaEm }) {
      if (subpedidoId !== sub.id || atelieId !== sub.atelieId) return null;
      sub = {
        ...sub,
        etiquetaCodigo,
        etiquetaValorSeguro: Number(valorSeguroDecimal),
        etiquetaEmitidaEm: emitidaEm.toISOString(),
      };
      return sub;
    },
  };
}

async function comServidor<T>(executar: (baseUrl: string) => Promise<T>): Promise<T> {
  const app = express();
  app.use(express.json());
  const service = createSubpedidoEtiquetaService({ repository: criarRepoFake() });
  app.use(
    `/api/v1${SUBPEDIDOS_ROUTE_PATH}`,
    createSubpedidoRoutes({
      authProvider: authProviderFake,
      autorizacaoRepository: autorizacaoFake,
      auditService: auditNoop,
      subpedidoService: service,
    }),
  );
  app.use(errorHandler);

  const server: Server = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });

  try {
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Endereço do servidor inválido.');
    }
    return await executar(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

describe('HU-12 / TC11 — Rotas HTTP de Subpedidos e Trava 428 para Peças Frágeis', () => {
  it('retorna 428 Precondition Required antes do aceite do guia frágil e 200 após aceite (titular e curador)', async () => {
    await comServidor(async (baseUrl) => {
      const base = `${baseUrl}/api/v1/atelies/${ATELIE_FRAGIL_ID}/subpedidos`;

      // Sem token -> 401
      const semAuth = await fetch(`${base}/${SUBPEDIDO_FRAGIL_ID}/etiqueta`, { method: 'POST' });
      assert.equal(semAuth.status, 401);

      // Usuário sem vínculo -> 403
      const invasor = await fetch(`${base}/${SUBPEDIDO_FRAGIL_ID}/etiqueta`, {
        method: 'POST',
        headers: { Authorization: 'Bearer token-invasor' },
      });
      assert.equal(invasor.status, 403);

      // Tentativa sem aceite do guia frágil -> 428 Precondition Required
      const bloqueada = await fetch(`${base}/${SUBPEDIDO_FRAGIL_ID}/etiqueta`, {
        method: 'POST',
        headers: { Authorization: 'Bearer token-titular' },
      });
      assert.equal(bloqueada.status, 428);
      const body428 = (await bloqueada.json()) as { codigo?: string; erro?: string };
      assert.equal(body428.codigo, SUBPEDIDO_ERROR_CODES.GUIA_EMBALAGEM_FRAGIL_NAO_ACEITO);

      // Curador ativo confirma leitura do guia seguro de embalagem -> 200
      const aceiteRes = await fetch(`${base}/${SUBPEDIDO_FRAGIL_ID}/guia-fragil/aceite`, {
        method: 'POST',
        headers: { Authorization: 'Bearer token-curador' },
      });
      assert.equal(aceiteRes.status, 200);
      const aceiteBody = (await aceiteRes.json()) as {
        subpedido: { guiaFragilAceito: boolean };
        guiaPassos: string[];
      };
      assert.equal(aceiteBody.subpedido.guiaFragilAceito, true);
      assert.ok(aceiteBody.guiaPassos.length >= 3);

      // Emissão liberada após aceite -> 200 com seguro de carga ativo
      const emitida = await fetch(`${base}/${SUBPEDIDO_FRAGIL_ID}/etiqueta`, {
        method: 'POST',
        headers: { Authorization: 'Bearer token-titular' },
      });
      assert.equal(emitida.status, 200);
      const body200 = (await emitida.json()) as {
        etiqueta: { etiquetaCodigo: string; declaracaoValorSeguroBrl: number; seguroCargaAtivo: boolean };
      };
      assert.match(body200.etiqueta.etiquetaCodigo, /^ETQ-/);
      assert.equal(body200.etiqueta.declaracaoValorSeguroBrl, 340);
      assert.equal(body200.etiqueta.seguroCargaAtivo, true);
    });
  });
});
