import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import { LocalSandboxEmailProvider } from '../../src/integrations/email.provider.js';
import { UnconfiguredWhatsAppProvider } from '../../src/integrations/whatsapp.provider.js';
import { executarFiscalizacaoSlaPostagem } from '../../src/jobs/checkPostageSla.job.js';
import { createNotificationJobProcessor } from '../../src/queues/notification.processor.js';
import {
  createNotificationProducer,
  type NotificationJobData,
  type NotificationQueueClient,
} from '../../src/queues/notification.queue.js';
import type {
  LogNotificacaoPersistido,
  NotificacaoLogRepository,
} from '../../src/repositories/contracts/notificacoes.contracts.js';
import type { SubpedidoSlaRepository } from '../../src/repositories/contracts/slaPostagem.contracts.js';
import { prismaSubpedidoSlaRepository } from '../../src/repositories/prismaSubpedidoSla.repository.js';

describe('Processamento Assíncrono — Worker SLA configurado + transição ENFILEIRADA -> ENVIADA com stub sem Redis', () => {
  it('confirma que prismaSubpedidoSlaRepository está configurado (substituindo placeholder unconfigured)', () => {
    assert.equal(prismaSubpedidoSlaRepository.configurado, true);
    assert.equal(typeof prismaSubpedidoSlaRepository.listarAguardandoPostagem, 'function');
  });

  it('detecta subpedido em atraso de SLA, enfileira notificação ENFILEIRADA e processa para ENVIADA via fila/e-mail stub sem Redis', async () => {
    const logs = new Map<string, LogNotificacaoPersistido>();
    const filaLocalStub: Array<{ id: string; data: NotificationJobData }> = [];

    const logRepoStub: NotificacaoLogRepository = {
      async garantirRegistroIdempotente(input) {
        const existente = [...logs.values()].find((l) => l.idempotencyKey === input.idempotencyKey);
        if (existente) return { log: existente, criado: false };
        const now = new Date();
        const log: LogNotificacaoPersistido = {
          id: crypto.randomUUID(),
          eventoOrigem: input.eventoOrigem,
          pedidoId: input.pedidoId ?? null,
          subpedidoId: input.subpedidoId ?? null,
          usuarioId: input.usuarioId ?? null,
          atelieId: input.atelieId ?? null,
          destinatarioMascarado: input.destinatarioMascarado,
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
          proximaTentativaEm: null,
          enviadoEm: null,
          criadoEm: now,
          atualizadoEm: now,
        };
        logs.set(log.id, log);
        return { log, criado: true };
      },
      async vincularJobId(id, jobId) {
        const l = logs.get(id);
        if (l) logs.set(id, { ...l, jobId });
      },
      async marcarProcessando(id, tentativa, agora = new Date()) {
        const l = logs.get(id);
        if (!l || l.status === 'ENVIADA' || l.status === 'IGNORADA') {
          return { podeProcessar: false, log: l ?? null };
        }
        const atualizado: LogNotificacaoPersistido = {
          ...l,
          status: 'PROCESSANDO',
          tentativas: tentativa,
          atualizadoEm: agora,
        };
        logs.set(id, atualizado);
        return { podeProcessar: true, log: atualizado };
      },
      async marcarEnviada(id, dados) {
        const l = logs.get(id)!;
        const atualizado: LogNotificacaoPersistido = {
          ...l,
          status: 'ENVIADA',
          provedor: dados.provedor,
          provedorMensagemId: dados.provedorMensagemId,
          enviadoEm: dados.enviadoEm ?? new Date(),
          atualizadoEm: new Date(),
        };
        logs.set(id, atualizado);
        return atualizado;
      },
      async marcarFalhaTransitoria(id, dados) {
        const l = logs.get(id)!;
        const atualizado: LogNotificacaoPersistido = {
          ...l,
          status: 'FALHA_TRANSITORIA',
          erroCodigo: dados.erroCodigo,
          erroSanitizado: dados.erroSanitizado,
          proximaTentativaEm: dados.proximaTentativaEm,
          atualizadoEm: new Date(),
        };
        logs.set(id, atualizado);
        return atualizado;
      },
      async marcarFalhaPermanente(id, dados) {
        const l = logs.get(id)!;
        const atualizado: LogNotificacaoPersistido = {
          ...l,
          status: 'FALHA_PERMANENTE',
          provedor: dados.provedor ?? l.provedor,
          erroCodigo: dados.erroCodigo,
          erroSanitizado: dados.erroSanitizado,
          atualizadoEm: new Date(),
        };
        logs.set(id, atualizado);
        return atualizado;
      },
      async marcarIgnorada(id, dados) {
        const l = logs.get(id)!;
        const atualizado: LogNotificacaoPersistido = {
          ...l,
          status: 'IGNORADA',
          erroCodigo: dados.erroCodigo,
          erroSanitizado: dados.erroSanitizado,
          atualizadoEm: new Date(),
        };
        logs.set(id, atualizado);
        return atualizado;
      },
      async buscarPorId(id) {
        return logs.get(id) ?? null;
      },
      async buscarPorIdempotencyKey(idempotencyKey) {
        return [...logs.values()].find((l) => l.idempotencyKey === idempotencyKey) ?? null;
      },
      async listarPorUsuario(usuarioId) {
        return [...logs.values()].filter((l) => l.usuarioId === usuarioId);
      },
      async obterResumoMonitoramento() {
        return {
          total: logs.size,
          enfileiradas: 0,
          processando: 0,
          enviadas: [...logs.values()].filter((l) => l.status === 'ENVIADA').length,
          falhasTransitorias: 0,
          falhasPermanentes: 0,
          ignoradas: 0,
        };
      },
    };

    const queueClientStub: NotificationQueueClient = {
      async add(_name, data) {
        const id = `job_stub_${filaLocalStub.length + 1}`;
        filaLocalStub.push({ id, data });
        return { id };
      },
      async close() {},
    };

    const subpedidoSlaStub: SubpedidoSlaRepository = {
      configurado: true,
      async listarAguardandoPostagem() {
        return [
          {
            subpedidoId: '70000000-0000-4000-8000-000000000001',
            pedidoId: '60000000-0000-4000-8000-000000000001',
            codigoPedido: 'OR-SLA001',
            atelieId: '30000000-0000-4000-8000-000000000001',
            atelieNome: 'Ateliê Barro Vivo · Alto do Moura',
            titularUsuarioId: '10000000-0000-4000-8000-000000000001',
            titularNome: 'Mestre José Vitalino Neto',
            titularEmail: 'mestre.caruaru.demo@origem.local',
            titularWhatsapp: null,
            consentimentoWhatsappTitular: false,
            statusLogistico: 'AGUARDANDO_POSTAGEM',
            codigoRastreio: null,
            dataPostagem: null,
            pagamentoAprovadoEm: new Date('2026-11-10T12:00:00.000Z'),
            resumoItens: ['1x Trio de Forrozeiros em Barro'],
          },
        ];
      },
    };

    const producer = createNotificationProducer({
      queue: queueClientStub,
      logRepository: logRepoStub,
    });

    // 1. Executa fiscalização SLA em data após 6+ dias úteis -> enfileira alerta ENFILEIRADA
    const resumo = await executarFiscalizacaoSlaPostagem(
      { subpedidoRepository: subpedidoSlaStub, producer },
      new Date('2026-11-24T12:00:00.000Z'),
    );
    assert.equal(resumo.repositoryConfigurado, true);
    assert.equal(resumo.subpedidosAvaliados, 1);
    assert.equal(resumo.subpedidosEmAlertaDia5, 1);
    assert.equal(resumo.alertasEnfileirados, 1);
    assert.ok(filaLocalStub.length >= 1);

    const logAntes = logs.get(filaLocalStub[0]!.data.logNotificacaoId)!;
    assert.equal(logAntes.status, 'ENFILEIRADA');

    // 2. Processa o job usando LocalSandboxEmailProvider -> transita para ENVIADA
    const sandboxEmail = new LocalSandboxEmailProvider('Origem <nao-responda@origem.local>');
    const processor = createNotificationJobProcessor({
      emailProvider: sandboxEmail,
      whatsappProvider: new UnconfiguredWhatsAppProvider(),
      logRepository: logRepoStub,
    });

    const jobStub = {
      id: filaLocalStub[0]!.id,
      data: filaLocalStub[0]!.data,
      attemptsMade: 0,
      opts: { attempts: 3 },
    };

    const resultado = await processor(jobStub as never);
    assert.equal(resultado.enviado, true);
    assert.equal(resultado.provider, 'local_sandbox');

    const logDepois = logs.get(filaLocalStub[0]!.data.logNotificacaoId)!;
    assert.equal(logDepois.status, 'ENVIADA');
    assert.equal(sandboxEmail.listarCapturadas().length, 1);
  });
});
