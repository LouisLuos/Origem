import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type {
  EmailProvider,
  WhatsAppProvider,
} from '../../src/integrations/notificacaoProvider.contracts.js';
import { createNotificationJobProcessor } from '../../src/queues/notification.processor.js';
import {
  createNotificationProducer,
  type NotificationJobData,
} from '../../src/queues/notification.queue.js';
import type {
  OutboxEventoRecord,
  NotificacaoOutboxRepository,
} from '../../src/repositories/contracts/notificacaoOutbox.contracts.js';
import type {
  LogNotificacaoPersistido,
  NotificacaoLogRepository,
} from '../../src/repositories/contracts/notificacoes.contracts.js';
import { unconfiguredSubpedidoSlaRepository } from '../../src/repositories/contracts/slaPostagem.contracts.js';
import { createPrismaSubpedidoSlaRepository } from '../../src/repositories/prismaSubpedidoSla.repository.js';
import { startAsyncWorker } from '../../src/worker.js';

function createInMemoryLogRepo(): {
  repo: NotificacaoLogRepository;
  logs: Map<string, LogNotificacaoPersistido>;
} {
  const logs = new Map<string, LogNotificacaoPersistido>();

  const repo: NotificacaoLogRepository = {
    async garantirRegistroIdempotente(input) {
      for (const existing of logs.values()) {
        if (existing.idempotencyKey === input.idempotencyKey) {
          return { log: existing, criado: false };
        }
      }
      const now = new Date();
      const log: LogNotificacaoPersistido = {
        id: `log-${logs.size + 1}`,
        eventoOrigem: input.eventoOrigem,
        pedidoId: input.pedidoId ?? null,
        subpedidoId: input.subpedidoId ?? null,
        usuarioId: input.usuarioId ?? null,
        atelieId: input.atelieId ?? null,
        destinatario: input.destinatarioMascarado,
        canal: input.canal,
        template: input.template,
        status: input.statusInicial ?? 'ENFILEIRADA',
        tentativas: 0,
        maxTentativas: input.maxTentativas,
        provedor: null,
        provedorMensagemId: null,
        erroCodigo: input.motivoIgnoradaCodigo ?? null,
        erroSanitizado: input.motivoIgnoradaSanitizado ?? null,
        idempotencyKey: input.idempotencyKey,
        jobId: null,
        correlationId: input.correlationId ?? null,
        criadoEm: now,
        ultimaTentativaEm: null,
        proximaTentativaEm: null,
        enviadoEm: null,
        atualizadoEm: now,
      };
      logs.set(log.id, log);
      return { log, criado: true };
    },
    async vincularJobId(logId, jobId) {
      const log = logs.get(logId);
      if (log) logs.set(logId, { ...log, jobId });
    },
    async buscarPorId(logId) {
      return logs.get(logId) ?? null;
    },
    async buscarPorIdempotencyKey(idempotencyKey) {
      for (const log of logs.values()) {
        if (log.idempotencyKey === idempotencyKey) return log;
      }
      return null;
    },
    async marcarProcessando(logId, tentativaAtual, agora = new Date()) {
      const log = logs.get(logId);
      if (!log || log.status === 'ENVIADA' || log.status === 'IGNORADA') {
        return { podeProcessar: false, log: log ?? null };
      }
      const updated = {
        ...log,
        status: 'PROCESSANDO' as const,
        tentativas: tentativaAtual,
        ultimaTentativaEm: agora,
      };
      logs.set(logId, updated);
      return { podeProcessar: true, log: updated };
    },
    async marcarEnviada(logId, dados) {
      const log = logs.get(logId)!;
      const updated = {
        ...log,
        status: 'ENVIADA' as const,
        provedor: dados.provedor,
        provedorMensagemId: dados.provedorMensagemId ?? null,
        enviadoEm: dados.enviadoEm ?? new Date(),
      };
      logs.set(logId, updated);
      return updated;
    },
    async marcarFalhaTransitoria(logId, dados) {
      const log = logs.get(logId)!;
      const updated = {
        ...log,
        status: 'FALHA_TRANSITORIA' as const,
        erroCodigo: dados.erroCodigo,
        erroSanitizado: dados.erroSanitizado,
        proximaTentativaEm: dados.proximaTentativaEm,
      };
      logs.set(logId, updated);
      return updated;
    },
    async marcarFalhaPermanente(logId, dados) {
      const log = logs.get(logId)!;
      const updated = {
        ...log,
        status: 'FALHA_PERMANENTE' as const,
        erroCodigo: dados.erroCodigo,
        erroSanitizado: dados.erroSanitizado,
        provedor: dados.provedor ?? log.provedor,
      };
      logs.set(logId, updated);
      return updated;
    },
    async marcarIgnorada(logId, dados) {
      const log = logs.get(logId)!;
      const updated = {
        ...log,
        status: 'IGNORADA' as const,
        erroCodigo: dados.erroCodigo,
        erroSanitizado: dados.erroSanitizado,
      };
      logs.set(logId, updated);
      return updated;
    },
    async listarPorUsuario(usuarioId) {
      return [...logs.values()].filter((l) => l.usuarioId === usuarioId);
    },
    async obterResumo() {
      const items = [...logs.values()];
      return {
        total: items.length,
        enfileiradas: items.filter((i) => i.status === 'ENFILEIRADA').length,
        processando: items.filter((i) => i.status === 'PROCESSANDO').length,
        enviadas: items.filter((i) => i.status === 'ENVIADA').length,
        falhasTransitorias: items.filter((i) => i.status === 'FALHA_TRANSITORIA').length,
        falhasPermanentes: items.filter((i) => i.status === 'FALHA_PERMANENTE').length,
        ignoradas: items.filter((i) => i.status === 'IGNORADA').length,
      };
    },
  };

  return { repo, logs };
}

describe('Worker Assíncrono — SLA real, resiliência sem Redis e processamento local', () => {
  it('mapeia subpedidos reais no prismaSubpedidoSlaRepository e preserva stub para testes isolados', async () => {
    assert.equal(unconfiguredSubpedidoSlaRepository.configurado, false);

    const repoReal = createPrismaSubpedidoSlaRepository({
      databaseConfigured: true,
      findPendingSubpedidos: async () => [
        {
          id: 'sub-1',
          pedidoId: 'ped-1',
          atelieId: 'at-1',
          codigoRastreio: null,
          dataPostagem: null,
          criadoEm: new Date('2026-11-10T10:00:00Z'),
          pedido: {
            codigoPedido: 'ORIGEM-2026-100',
            pagoEm: new Date('2026-11-10T10:05:00Z'),
            criadoEm: new Date('2026-11-10T10:00:00Z'),
          },
          atelie: {
            nomeComercial: 'Ateliê Barro Vivo',
            artesao: {
              usuario: {
                id: 'usr-art-1',
                nome: 'Mestre Severino',
                email: 'artesao@origem.demo',
                telefoneWhatsapp: '81991001001',
              },
            },
          },
          itens: [{ tituloHistorico: 'Trio de Forrozeiros', quantidade: 2 }],
        },
      ],
    });

    assert.equal(repoReal.configurado, true);
    const pendentes = await repoReal.listarAguardandoPostagem();
    assert.equal(pendentes.length, 1);
    assert.equal(pendentes[0]?.subpedidoId, 'sub-1');
    assert.equal(pendentes[0]?.codigoPedido, 'ORIGEM-2026-100');
    assert.deepEqual(pendentes[0]?.resumoItens, ['2x Trio de Forrozeiros']);
  });

  it('não quebra quando o Redis está indisponível e sobe em modo degradado com shutdown limpo', async () => {
    const eventosLog: Record<string, unknown>[] = [];
    const runtime = await startAsyncWorker({
      checkRedis: async () => false,
      subpedidoSlaRepository: createPrismaSubpedidoSlaRepository({
        databaseConfigured: true,
        findPendingSubpedidos: async () => [],
      }),
      disconnectDb: async () => {},
      logger: (reg) => eventosLog.push(reg),
    });

    assert.equal(runtime.modo, 'degradado_sem_redis');
    assert.equal(runtime.redisDisponivel, false);
    assert.equal(runtime.slaSubpedidoRepoConfigurado, true);
    assert.ok(eventosLog.some((e) => e.evento === 'NOTIFICATION_WORKER_DEGRADED_NO_REDIS'));

    await runtime.executarCicloOutbox();
    await runtime.executarCicloSla();
    await runtime.stop();
  });

  it('processa eventos assíncronos do Outbox e SLA Dia 5 ponta a ponta em memória (sem Redis externo)', async () => {
    const { repo: logRepo, logs } = createInMemoryLogRepo();
    const emailsEnviados: Array<{ destinatario: string; assunto: string }> = [];

    const emailProvider: EmailProvider = {
      nome: 'stub-email-local',
      configurado: true,
      async enviarEmail(req) {
        emailsEnviados.push({ destinatario: req.para, assunto: req.assunto });
        return { provider: 'stub-email-local', messageId: `msg-${emailsEnviados.length}` };
      },
    };
    const whatsappProvider: WhatsAppProvider = {
      nome: 'disabled',
      configurado: false,
      async enviarMensagem() {
        return { provider: 'disabled', messageId: null };
      },
    };

    const processor = createNotificationJobProcessor({
      emailProvider,
      whatsappProvider,
      logRepository: logRepo,
      defaultBackoffInitialMs: 50,
    });

    const filaEmMemoria: NotificationJobData[] = [];
    const pedidoUuid = '11111111-1111-4111-8111-111111111111';
    const subpedidoUuid = '22222222-2222-4222-8222-222222222222';
    const atelieUuid = '33333333-3333-4333-8333-333333333333';
    const pecaUuid = '44444444-4444-4444-8444-444444444444';
    const compradorUuid = '55555555-5555-4555-8555-555555555555';
    const titularUuid = '66666666-6666-4666-8666-666666666666';

    const outboxEventos: OutboxEventoRecord[] = [
      {
        id: 'outbox-1',
        tipoEvento: 'PagamentoAprovado',
        aggregateId: pedidoUuid,
        idempotencyKey: `pag_aprovado_${pedidoUuid}`,
        status: 'PENDENTE',
        tentativasPublicacao: 0,
        erroSanitizado: null,
        criadoEm: new Date(),
        publicadoEm: null,
        payload: {
          pedidoId: pedidoUuid,
          codigoPedido: 'ORIGEM-2026-777',
          aprovadoEm: new Date().toISOString(),
          metodoPagamento: 'PIX',
          comprador: {
            usuarioId: compradorUuid,
            nome: 'Maria Clara',
            email: 'comprador@origem.demo',
            consentimentoWhatsapp: false,
          },
          valorTotalPecas: 185.0,
          valorTotalFrete: 25.0,
          valorTotalPedido: 210.0,
          atelies: [
            {
              subpedidoId: subpedidoUuid,
              atelieId: atelieUuid,
              atelieNome: 'Ateliê Barro Vivo',
              titularUsuarioId: titularUuid,
              titularNome: 'Mestre Severino',
              titularEmail: 'artesao.outbox@origem.demo',
              consentimentoWhatsappTitular: false,
              valorFreteAtelie: 25.0,
            },
          ],
          itens: [
            {
              subpedidoId: subpedidoUuid,
              atelieId: atelieUuid,
              atelieNome: 'Ateliê Barro Vivo',
              poloCultural: 'Alto do Moura',
              pecaId: pecaUuid,
              tituloPeca: 'Trio de Forrozeiros',
              quantidade: 1,
              precoUnitario: 185.0,
              subtotalItem: 185.0,
              isFragil: true,
            },
          ],
        },
      },
    ];

    const outboxRepo: NotificacaoOutboxRepository = {
      async listarPendentes() {
        return outboxEventos.filter((e) => e.status === 'PENDENTE');
      },
      async marcarPublicado(id) {
        const item = outboxEventos.find((e) => e.id === id);
        if (item) Object.assign(item, { status: 'PUBLICADO', publicadoEm: new Date() });
      },
      async registrarFalhaPublicacao(id, erro) {
        const item = outboxEventos.find((e) => e.id === id);
        if (item) Object.assign(item, { status: 'FALHA', erroSanitizado: erro });
      },
    };

    const slaRepoReal = createPrismaSubpedidoSlaRepository({
      databaseConfigured: true,
      findPendingSubpedidos: async () => [
        {
          id: '77777777-7777-4777-8777-777777777777',
          pedidoId: '88888888-8888-4888-8888-888888888888',
          atelieId: atelieUuid,
          codigoRastreio: null,
          dataPostagem: null,
          criadoEm: new Date('2026-01-05T10:00:00Z'),
          pedido: {
            codigoPedido: 'ORIGEM-2026-500',
            pagoEm: new Date('2026-01-05T10:00:00Z'),
            criadoEm: new Date('2026-01-05T10:00:00Z'),
          },
          atelie: {
            nomeComercial: 'Ateliê Barro Vivo',
            artesao: {
              usuario: {
                id: titularUuid,
                nome: 'Mestre Severino',
                email: 'artesao@origem.demo',
                telefoneWhatsapp: null,
              },
            },
          },
          itens: [{ tituloHistorico: 'Trio de Forrozeiros', quantidade: 1 }],
        },
      ],
    });

    const runtime = await startAsyncWorker({
      checkRedis: async () => true,
      emailProvider,
      whatsappProvider,
      logRepository: logRepo,
      outboxRepository: outboxRepo,
      subpedidoSlaRepository: slaRepoReal,
      outboxIntervalMs: 60_000,
      disconnectDb: async () => {},
      logger: () => {},
      createProducer: (repo) =>
        createNotificationProducer({
          logRepository: repo,
          queue: {
            async add(_name, data) {
              filaEmMemoria.push(data);
              return { id: `job-${filaEmMemoria.length}` };
            },
            async close() {},
          },
        }),
      createWorker: () => ({
        worker: {} as never,
        async close() {},
      }),
    });

    try {
      assert.equal(runtime.modo, 'ativo');
      assert.equal(runtime.slaSubpedidoRepoConfigurado, true);

      // Ciclo SLA Dia 5 usando repositório real
      await runtime.executarCicloSla();

      // Processa os jobs enfileirados (Outbox + SLA) pelo processador real do Worker
      assert.ok(filaEmMemoria.length >= 2);
      for (let i = 0; i < filaEmMemoria.length; i += 1) {
        await processor({
          id: `job-${i + 1}`,
          data: filaEmMemoria[i]!,
          attemptsMade: 0,
          opts: { attempts: 3 },
        } as never);
      }

      assert.equal(outboxEventos[0]?.status, 'PUBLICADO');
      assert.ok(emailsEnviados.some((e) => e.destinatario === 'comprador@origem.demo'));
      assert.ok(emailsEnviados.some((e) => e.destinatario === 'artesao@origem.demo'));
      assert.ok(
        [...logs.values()].filter((l) => l.canal === 'EMAIL').every((l) => l.status === 'ENVIADA'),
      );
    } finally {
      await runtime.stop();
    }
  });
});
