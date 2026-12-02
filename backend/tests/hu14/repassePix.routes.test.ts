import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { Server } from 'node:http';
import { describe, it } from 'node:test';
import express from 'express';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import type { AuthIdentityProvider } from '../../src/repositories/contracts/auth.contracts.js';
import type { AtelieAutorizacaoRepository } from '../../src/repositories/contracts/hu03.contracts.js';
import type {
  CriarRepasseCustodiaRepoInput,
  RepassePixPersistido,
  RepassePixRepository,
  SubpedidoParaRepasse,
} from '../../src/repositories/contracts/repassesPix.contracts.js';
import { createRepassePixRoutes } from '../../src/routes/repassePix.routes.js';
import { createRepassePixService } from '../../src/services/repassePix.service.js';

const TITULAR_ID = '11111111-1111-4111-8111-111111111111';
const CURADOR_ID = '22222222-2222-4222-8222-222222222222';
const ADMIN_ID = '99999999-9999-4999-8999-999999999999';
const ATELIE_ID = '33333333-3333-4333-8333-333333333333';
const SUBPEDIDO_ID = '44444444-4444-4444-8444-444444444444';

async function withServer(
  app: express.Express,
  fn: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  try {
    await fn(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function buildTestApp() {
  const repasses = new Map<string, RepassePixPersistido>();
  const subpedido: SubpedidoParaRepasse = {
    id: SUBPEDIDO_ID,
    pedidoId: crypto.randomUUID(),
    codigoPedido: 'ORI-2026-3001',
    atelieId: ATELIE_ID,
    artesaoId: crypto.randomUUID(),
    valorPecasSubpedido: 500,
    comissaoTotalItens: 60,
    statusLogistico: 'POSTADO',
    dataEntrega: null,
    tipoChavePixArtesao: 'EMAIL',
    chavePixCriptografadaArtesao: 'enc:v1:segredo',
  };

  const repo: RepassePixRepository = {
    async buscarSubpedidoComArtesao(id) {
      return id === SUBPEDIDO_ID ? subpedido : null;
    },
    async buscarRepassePorSubpedido(id) {
      return repasses.get(id) ?? null;
    },
    async criarRepasseEmCustodia(input: CriarRepasseCustodiaRepoInput) {
      const r: RepassePixPersistido = {
        id: crypto.randomUUID(),
        subpedidoId: input.subpedidoId,
        codigoPedido: subpedido.codigoPedido,
        atelieId: input.atelieId,
        artesaoId: input.artesaoId,
        valorBrutoPecas: input.valorBrutoPecas,
        taxaComissaoPercentual: input.taxaComissaoPercentual,
        valorComissaoPlataforma: input.valorComissaoPlataforma,
        valorLiquidoArtesao: input.valorLiquidoArtesao,
        tipoChavePixSnapshot: input.tipoChavePixSnapshot,
        chavePixCriptografadaSnapshot: input.chavePixCriptografadaSnapshot,
        status: 'RETIDO_EM_CUSTODIA',
        statusLogisticoSubpedido: 'POSTADO',
        dataEntregaConfirmada: null,
        dataPrevisaoLiberacao: null,
        idempotencyKey: input.idempotencyKey,
        codigoEndToEndBacen: null,
        liquidadoEm: null,
        motivoCongelamento: null,
        congeladoEm: null,
        criadoEm: new Date('2026-12-01T10:00:00.000Z'),
      };
      repasses.set(r.subpedidoId, r);
      return r;
    },
    async registrarEntregaEPrevisaoD7(id, dataEntrega, dataPrevisaoLiberacao) {
      const r = repasses.get(id)!;
      const updated: RepassePixPersistido = {
        ...r,
        statusLogisticoSubpedido: 'ENTREGUE',
        dataEntregaConfirmada: dataEntrega,
        dataPrevisaoLiberacao,
      };
      repasses.set(id, updated);
      return updated;
    },
    async congelarRepassePorDisputa(id, motivo, congeladoEm) {
      const r = repasses.get(id)!;
      const updated: RepassePixPersistido = {
        ...r,
        status: 'CONGELADO_POR_DISPUTA',
        motivoCongelamento: motivo,
        congeladoEm,
      };
      repasses.set(id, updated);
      return updated;
    },
    async listarRepassesElegiveisLiquidacao(referencia) {
      return [...repasses.values()].filter(
        (r) =>
          r.status === 'RETIDO_EM_CUSTODIA' &&
          r.dataPrevisaoLiberacao !== null &&
          r.dataPrevisaoLiberacao.getTime() <= referencia.getTime(),
      );
    },
    async marcarLiquidadoPix(repasseId, codigoEndToEndBacen, liquidadoEm) {
      const r = [...repasses.values()].find((item) => item.id === repasseId)!;
      const updated: RepassePixPersistido = {
        ...r,
        status: 'LIQUIDADO_PIX',
        codigoEndToEndBacen,
        liquidadoEm,
      };
      repasses.set(updated.subpedidoId, updated);
      return updated;
    },
    async listarRepassesDoAtelie(atelieId) {
      return [...repasses.values()].filter((r) => r.atelieId === atelieId);
    },
    async usuarioEhAdministrador(userId) {
      return userId === ADMIN_ID;
    },
  };

  const authProvider: AuthIdentityProvider = {
    async verify(creds) {
      if (creds.bearerToken === 'token-titular') {
        return { status: 'AUTHENTICATED', identity: { userId: TITULAR_ID } };
      }
      if (creds.bearerToken === 'token-curador') {
        return { status: 'AUTHENTICATED', identity: { userId: CURADOR_ID } };
      }
      if (creds.bearerToken === 'token-admin') {
        return { status: 'AUTHENTICATED', identity: { userId: ADMIN_ID } };
      }
      return { status: 'UNAUTHENTICATED', reason: 'Token inválido' };
    },
  };

  const autorizacaoRepository: AtelieAutorizacaoRepository = {
    async findRelacionamentoUsuarioAtelie(usuarioId, atelieId) {
      if (atelieId !== ATELIE_ID) return null;
      if (usuarioId === TITULAR_ID) {
        return {
          atelieId,
          statusAtelie: 'ATIVO',
          ehTitular: true,
          ehCuradorVinculado: false,
        };
      }
      if (usuarioId === CURADOR_ID) {
        return {
          atelieId,
          statusAtelie: 'ATIVO',
          ehTitular: false,
          ehCuradorVinculado: true,
        };
      }
      return null;
    },
    async listRelacionamentosUsuario() {
      return [];
    },
  };

  const repasseService = createRepassePixService({
    repository: repo,
    now: () => new Date('2026-12-10T10:00:00.000Z'),
  });

  const app = express();
  app.use(express.json());
  app.use(
    '/api/v1/repasses',
    createRepassePixRoutes({ authProvider, autorizacaoRepository, repasseService }),
  );
  app.use(errorHandler);
  return app;
}

describe('HU-14 (TC13) · Rotas HTTP /api/v1/repasses e RBAC financeiro', () => {
  it('bloqueia curador no extrato financeiro (403 - Invariante 5.5) e permite ciclo D+7 -> liquidação Pix para titular/admin', async () => {
    await withServer(buildTestApp(), async (baseUrl) => {
      // Curador NÃO pode ver extrato de repasses (403)
      const resCurador = await fetch(`${baseUrl}/api/v1/repasses/atelies/${ATELIE_ID}`, {
        headers: { Authorization: 'Bearer token-curador' },
      });
      assert.equal(resCurador.status, 403);

      // Entrega em 01/12/2026 -> inicia contagem D+7 (08/12/2026)
      const resEntrega = await fetch(
        `${baseUrl}/api/v1/repasses/subpedidos/${SUBPEDIDO_ID}/entrega`,
        {
          method: 'POST',
          headers: {
            Authorization: 'Bearer token-admin',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ dataEntrega: '2026-12-01T10:00:00.000Z' }),
        },
      );
      assert.equal(resEntrega.status, 200);

      // Titular tenta acionar rotina diária -> 403
      const resJobForbidden = await fetch(`${baseUrl}/api/v1/repasses/liquidar-diario`, {
        method: 'POST',
        headers: { Authorization: 'Bearer token-titular' },
      });
      assert.equal(resJobForbidden.status, 403);

      // Admin aciona rotina diária em 10/12/2026 -> 200 liquida com E2E BACEN
      const resJob = await fetch(`${baseUrl}/api/v1/repasses/liquidar-diario`, {
        method: 'POST',
        headers: { Authorization: 'Bearer token-admin' },
      });
      assert.equal(resJob.status, 200);
      const jobBody = (await resJob.json()) as { dados: { liquidados: number } };
      assert.equal(jobBody.dados.liquidados, 1);

      // Titular consulta extrato -> 200 com total liquidado = 440 (500 - 60)
      const resExtrato = await fetch(`${baseUrl}/api/v1/repasses/atelies/${ATELIE_ID}`, {
        headers: { Authorization: 'Bearer token-titular' },
      });
      assert.equal(resExtrato.status, 200);
      const extratoBody = (await resExtrato.json()) as {
        dados: { resumo: { totalLiquidadoPix: number } };
      };
      assert.equal(extratoBody.dados.resumo.totalLiquidadoPix, 440);
    });
  });
});
