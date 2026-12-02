import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { Server } from 'node:http';
import { describe, it } from 'node:test';
import express from 'express';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import type { AuthIdentityProvider } from '../../src/repositories/contracts/auth.contracts.js';
import {
  MENSAGEM_PRAZO_48H_EXPIRADO,
  type ArbitrarDisputaRepoInput,
  type CriarDisputaRepoInput,
  type DisputaPersistida,
  type DisputaRepository,
  type StatusDisputaDominio,
  type SubpedidoParaDisputa,
} from '../../src/repositories/contracts/disputas.contracts.js';
import { createDisputaRoutes } from '../../src/routes/disputa.routes.js';
import { createDisputaService } from '../../src/services/disputa.service.js';

const COMPRADOR_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_ID = '99999999-9999-4999-8999-999999999999';
const SUBPEDIDO_DENTRO_PRAZO = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SUBPEDIDO_EXPIRADO = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const FOTOS_VALIDAS = [
  { tipo: 'EMBALAGEM_EXTERNA' as const, url: 'https://cdn.origem.local/emb.jpg' },
  { tipo: 'ETIQUETA' as const, url: 'https://cdn.origem.local/etiq.jpg' },
  { tipo: 'PECA_DANIFICADA' as const, url: 'https://cdn.origem.local/peca.jpg' },
];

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
  const subpedidos = new Map<string, SubpedidoParaDisputa>([
    [
      SUBPEDIDO_DENTRO_PRAZO,
      {
        id: SUBPEDIDO_DENTRO_PRAZO,
        pedidoId: '10000000-0000-4000-8000-000000000001',
        codigoPedido: 'ORI-2026-1001',
        compradorId: COMPRADOR_ID,
        atelieId: '20000000-0000-4000-8000-000000000001',
        nomeAtelie: 'Ateliê Alto do Moura',
        valorPecasSubpedido: 180,
        valorFreteSubpedido: 20,
        valorTotalSubpedido: 200,
        statusLogistico: 'ENTREGUE',
        statusRepasse: 'RETIDO_EM_CUSTODIA',
        dataEntrega: new Date('2026-12-01T12:00:00.000Z'),
        possuiDisputa: false,
      },
    ],
    [
      SUBPEDIDO_EXPIRADO,
      {
        id: SUBPEDIDO_EXPIRADO,
        pedidoId: '10000000-0000-4000-8000-000000000002',
        codigoPedido: 'ORI-2026-1002',
        compradorId: COMPRADOR_ID,
        atelieId: '20000000-0000-4000-8000-000000000001',
        nomeAtelie: 'Ateliê Alto do Moura',
        valorPecasSubpedido: 150,
        valorFreteSubpedido: 20,
        valorTotalSubpedido: 170,
        statusLogistico: 'ENTREGUE',
        statusRepasse: 'RETIDO_EM_CUSTODIA',
        dataEntrega: new Date('2026-11-28T10:00:00.000Z'), // > 48h atrás
        possuiDisputa: false,
      },
    ],
  ]);

  const disputas = new Map<string, DisputaPersistida>();

  const repository: DisputaRepository = {
    async buscarSubpedidoPorId(id) {
      return subpedidos.get(id) ?? null;
    },
    async listarSubpedidosDoComprador(compradorId) {
      return [...subpedidos.values()].filter((s) => s.compradorId === compradorId);
    },
    async criarDisputaECongelarRepasse(input: CriarDisputaRepoInput) {
      const sub = subpedidos.get(input.subpedidoId)!;
      subpedidos.set(sub.id, {
        ...sub,
        statusLogistico: 'EM_DISPUTA',
        statusRepasse: 'CONGELADO_POR_DISPUTA',
        possuiDisputa: true,
      });
      const disputa: DisputaPersistida = {
        id: crypto.randomUUID(),
        subpedidoId: sub.id,
        codigoPedido: sub.codigoPedido,
        nomeAtelie: sub.nomeAtelie,
        valorTotalSubpedido: sub.valorTotalSubpedido,
        statusLogisticoSubpedido: 'EM_DISPUTA',
        statusRepasseSubpedido: 'CONGELADO_POR_DISPUTA',
        compradorId: input.compradorId,
        compradorNome: 'Maria Compradora',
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
      const list = [...disputas.values()];
      return status ? list.filter((d) => d.status === status) : list;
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
      return userId === ADMIN_ID;
    },
  };

  const authProvider: AuthIdentityProvider = {
    async verify(creds) {
      if (creds.bearerToken === 'token-comprador') {
        return { status: 'AUTHENTICATED', identity: { userId: COMPRADOR_ID } };
      }
      if (creds.bearerToken === 'token-admin') {
        return { status: 'AUTHENTICATED', identity: { userId: ADMIN_ID } };
      }
      return { status: 'UNAUTHENTICATED', reason: 'Token inválido' };
    },
  };

  const service = createDisputaService({
    repository,
    now: () => new Date('2026-12-02T12:00:00.000Z'),
  });

  const app = express();
  app.use(express.json());
  app.use('/api/v1/disputas', createDisputaRoutes({ authProvider, disputaService: service }));
  app.use(errorHandler);
  return app;
}

describe('HU-15 (TC14) · Rotas HTTP /api/v1/disputas', () => {
  it('fluxo HTTP completo: 401 sem token, 422 após 48h, 201 dentro de 48h, 403 não-admin e 200 arbitragem', async () => {
    await withServer(buildTestApp(), async (baseUrl) => {
      // 1) Sem autenticação -> 401
      const resNoAuth = await fetch(`${baseUrl}/api/v1/disputas`);
      assert.equal(resNoAuth.status, 401);

      // 2) Cenário 2: subpedido entregue há mais de 48h -> 422 com mensagem exata
      const resExpirado = await fetch(`${baseUrl}/api/v1/disputas`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-comprador',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          subpedidoId: SUBPEDIDO_EXPIRADO,
          motivo: 'Avaria física tardia',
          descricao: 'Tentativa de abrir queixa de transporte após 48 horas corridas.',
          fotosEvidencia: FOTOS_VALIDAS,
        }),
      });
      assert.equal(resExpirado.status, 422);
      const bodyExpirado = (await resExpirado.json()) as { mensagem?: string; erro?: string };
      assert.equal(bodyExpirado.mensagem ?? bodyExpirado.erro, MENSAGEM_PRAZO_48H_EXPIRADO);

      // 3) Cenário 1: abertura dentro de 48h -> 201 com EM_DISPUTA e CONGELADO_POR_DISPUTA
      const resCriada = await fetch(`${baseUrl}/api/v1/disputas`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-comprador',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          subpedidoId: SUBPEDIDO_DENTRO_PRAZO,
          motivo: 'Escultura quebrada no transporte',
          descricao: 'Caixa externa chegou danificada e a peça de barro partiu no meio.',
          fotosEvidencia: FOTOS_VALIDAS,
        }),
      });
      assert.equal(resCriada.status, 201);
      const bodyCriada = (await resCriada.json()) as { dados: DisputaPersistida };
      assert.equal(bodyCriada.dados.statusLogisticoSubpedido, 'EM_DISPUTA');
      assert.equal(bodyCriada.dados.statusRepasseSubpedido, 'CONGELADO_POR_DISPUTA');

      // 4) Comprador tentando acessar rota admin -> 403
      const resAdminForbidden = await fetch(`${baseUrl}/api/v1/disputas/admin/todas`, {
        headers: { Authorization: 'Bearer token-comprador' },
      });
      assert.equal(resAdminForbidden.status, 403);

      // 5) Cenário 3: Admin arbitra favorável -> 200 com reembolso 100% e repasse LIBERADO_POS_SEGURO
      const resArbitragem = await fetch(
        `${baseUrl}/api/v1/disputas/${bodyCriada.dados.id}/arbitragem`,
        {
          method: 'POST',
          headers: {
            Authorization: 'Bearer token-admin',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            decisao: 'FAVORAVEL_SEGURO',
            embalagemAdequada: true,
            danoTransportadora: true,
            laudoAdministrativo:
              'Laudo técnico comprova embalagem reforçada adequada e impacto sofrido na transportadora.',
          }),
        },
      );
      assert.equal(resArbitragem.status, 200);
      const bodyArbitragem = (await resArbitragem.json()) as { dados: DisputaPersistida };
      assert.equal(bodyArbitragem.dados.status, 'RESOLVIDA_SEGURO_FAVORAVEL');
      assert.equal(bodyArbitragem.dados.valorReembolsoComprador, 200);
      assert.equal(bodyArbitragem.dados.statusRepasseSubpedido, 'LIBERADO_POS_SEGURO');
      assert.equal(bodyArbitragem.dados.cobertoPorSeguroCarga, true);
    });
  });
});
