import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pingRedis } from './cache/redis.client.js';
import { prisma } from './config/database.js';
import { env } from './config/env.js';
import {
  createEmailProviderFromEnv,
  validarConfiguracaoProvedorEmail,
} from './integrations/email.provider.js';
import type { EmailProvider, WhatsAppProvider } from './integrations/notificacaoProvider.contracts.js';
import {
  createWhatsAppProviderFromEnv,
  validarConfiguracaoProvedorWhatsapp,
} from './integrations/whatsapp.provider.js';
import {
  iniciarAgendadorSlaPostagem,
  type AgendadorSlaPostagem,
} from './jobs/checkPostageSla.job.js';
import {
  createNotificationProducer,
  type NotificationProducer,
} from './queues/notification.queue.js';
import {
  createNotificationWorker,
  type NotificationWorkerHandle,
} from './queues/notification.worker.js';
import type { NotificacaoOutboxRepository } from './repositories/contracts/notificacaoOutbox.contracts.js';
import type { NotificacaoLogRepository } from './repositories/contracts/notificacoes.contracts.js';
import type { SubpedidoSlaRepository } from './repositories/contracts/slaPostagem.contracts.js';
import { prismaNotificacaoLogRepository } from './repositories/prismaNotificacaoLog.repository.js';
import { prismaNotificacaoOutboxRepository } from './repositories/prismaNotificacaoOutbox.repository.js';
import { prismaSubpedidoSlaRepository } from './repositories/prismaSubpedidoSla.repository.js';
import { createNotificacaoEventosService } from './services/notificacaoEventos.service.js';
import {
  createNotificacaoOutboxRelay,
  iniciarLoopOutboxRelay,
} from './services/notificacaoOutbox.relay.js';
import { sanitizarErroProvedor } from './utils/notificationPrivacy.util.js';

export interface StartAsyncWorkerDeps {
  readonly checkRedis?: () => Promise<boolean>;
  readonly emailProvider?: EmailProvider;
  readonly whatsappProvider?: WhatsAppProvider;
  readonly logRepository?: NotificacaoLogRepository;
  readonly outboxRepository?: NotificacaoOutboxRepository;
  readonly subpedidoSlaRepository?: SubpedidoSlaRepository;
  readonly createProducer?: (logRepository: NotificacaoLogRepository) => NotificationProducer;
  readonly createWorker?: (args: {
    emailProvider: EmailProvider;
    whatsappProvider: WhatsAppProvider;
    logRepository: NotificacaoLogRepository;
  }) => NotificationWorkerHandle;
  readonly outboxIntervalMs?: number;
  readonly disconnectDb?: () => Promise<void>;
  readonly logger?: (registro: Record<string, unknown>) => void;
}

export interface AsyncWorkerRuntime {
  readonly modo: 'ativo' | 'degradado_sem_redis';
  readonly redisDisponivel: boolean;
  readonly slaSubpedidoRepoConfigurado: boolean;
  readonly executarCicloOutbox: () => Promise<void>;
  readonly executarCicloSla: () => Promise<void>;
  readonly stop: () => Promise<void>;
}

/**
 * Inicializa o worker assíncrono (BullMQ + Outbox Relay + Fiscalização SLA de Postagem).
 * - Usa o repositório real `prismaSubpedidoSlaRepository` quando o banco está configurado.
 * - Não quebra nem encerra com erro caso o Redis não esteja acessível (sobe em modo degradado).
 */
export async function startAsyncWorker(
  deps: StartAsyncWorkerDeps = {},
): Promise<AsyncWorkerRuntime> {
  const log = deps.logger ?? ((registro) => console.info(JSON.stringify(registro)));
  const validacaoEmail = validarConfiguracaoProvedorEmail();
  const validacaoWhatsapp = validarConfiguracaoProvedorWhatsapp();
  const emailProvider = deps.emailProvider ?? createEmailProviderFromEnv();
  const whatsappProvider = deps.whatsappProvider ?? createWhatsAppProviderFromEnv();
  const logRepository = deps.logRepository ?? prismaNotificacaoLogRepository;
  const outboxRepository = deps.outboxRepository ?? prismaNotificacaoOutboxRepository;
  const subpedidoSlaRepository = deps.subpedidoSlaRepository ?? prismaSubpedidoSlaRepository;
  const disconnectDb = deps.disconnectDb ?? (() => prisma.$disconnect());

  let redisDisponivel = false;
  try {
    redisDisponivel = await (deps.checkRedis ?? (() => pingRedis()))();
  } catch {
    redisDisponivel = false;
  }

  if (!redisDisponivel) {
    log({
      timestamp: new Date().toISOString(),
      level: 'WARN',
      evento: 'NOTIFICATION_WORKER_DEGRADED_NO_REDIS',
      mensagem:
        'Redis inacessível no momento. Worker iniciado em modo degradado sem quebrar o processo; eventos permanecem seguros na tabela outbox_eventos_notificacao.',
      queue: env.NOTIFICATION_QUEUE_NAME,
      slaSubpedidoRepoConfigurado: subpedidoSlaRepository.configurado,
      emailProvider: emailProvider.nome,
      whatsappProvider: whatsappProvider.nome,
    });

    return {
      modo: 'degradado_sem_redis',
      redisDisponivel: false,
      slaSubpedidoRepoConfigurado: subpedidoSlaRepository.configurado,
      async executarCicloOutbox() {
        // Sem Redis, mantém eventos pendentes no outbox para entrega posterior.
      },
      async executarCicloSla() {
        // Sem Redis, evita falhas de enfileiramento no BullMQ.
      },
      async stop() {
        await disconnectDb().catch(() => {});
      },
    };
  }

  const producer = (deps.createProducer ??
    ((repo) => createNotificationProducer({ logRepository: repo })))(logRepository);

  const workerHandle = (deps.createWorker ??
    ((args) =>
      createNotificationWorker({
        emailProvider: args.emailProvider,
        whatsappProvider: args.whatsappProvider,
        logRepository: args.logRepository,
      })))({
    emailProvider,
    whatsappProvider,
    logRepository,
  });

  // Agendador de fiscalização SLA de postagem usando repositório real de subpedidos
  const agendadorSla: AgendadorSlaPostagem = iniciarAgendadorSlaPostagem({
    subpedidoRepository: subpedidoSlaRepository,
    producer,
  });

  // Relay periódico do Outbox Transacional (HU-10 -> HU-17)
  const eventosService = createNotificacaoEventosService({
    producer,
    logRepository,
  });
  const outboxRelay = createNotificacaoOutboxRelay({
    outboxRepository,
    eventosService,
  });
  const loopOutbox = iniciarLoopOutboxRelay({
    relay: outboxRelay,
    intervalMs: deps.outboxIntervalMs ?? env.OUTBOX_RELAY_INTERVAL_MS,
    onErro: (erroSanitizado) => {
      log({
        timestamp: new Date().toISOString(),
        level: 'WARN',
        evento: 'OUTBOX_RELAY_CYCLE_ERROR',
        erro: erroSanitizado,
      });
    },
  });

  await loopOutbox.executarAgora().catch((err: unknown) => {
    log({
      timestamp: new Date().toISOString(),
      level: 'WARN',
      evento: 'OUTBOX_RELAY_INITIAL_CYCLE_ERROR',
      erro: sanitizarErroProvedor(err),
    });
  });

  log({
    timestamp: new Date().toISOString(),
    level: 'INFO',
    evento: 'NOTIFICATION_WORKER_STARTED',
    queue: env.NOTIFICATION_QUEUE_NAME,
    prefix: env.REDIS_KEY_PREFIX,
    concurrency: env.NOTIFICATION_WORKER_CONCURRENCY,
    maxAttempts: env.NOTIFICATION_MAX_ATTEMPTS,
    backoffInitialMs: env.NOTIFICATION_BACKOFF_INITIAL_MS,
    emailProvider: emailProvider.nome,
    emailConfigurado: emailProvider.configurado,
    emailConfigValida: validacaoEmail.valido,
    emailConfigErros: validacaoEmail.erros,
    whatsappProvider: whatsappProvider.nome,
    whatsappConfigurado: whatsappProvider.configurado,
    whatsappConfigValida: validacaoWhatsapp.valido,
    whatsappConfigErros: validacaoWhatsapp.erros,
    slaSubpedidoRepoConfigurado: subpedidoSlaRepository.configurado,
  });

  return {
    modo: 'ativo',
    redisDisponivel: true,
    slaSubpedidoRepoConfigurado: subpedidoSlaRepository.configurado,
    async executarCicloOutbox() {
      await loopOutbox.executarAgora();
    },
    async executarCicloSla() {
      await agendadorSla.executarCiclo();
    },
    async stop() {
      agendadorSla.parar();
      loopOutbox.parar();
      await Promise.allSettled([workerHandle.close(), producer.fechar(), disconnectDb()]);
    },
  };
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  let runtime: AsyncWorkerRuntime | null = null;
  let encerrando = false;

  const handleShutdown = async (signal: string): Promise<void> => {
    if (encerrando) return;
    encerrando = true;
    console.info(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'INFO',
        evento: 'NOTIFICATION_WORKER_SHUTDOWN',
        signal,
      }),
    );
    await runtime?.stop();
    process.exit(0);
  };

  process.on('SIGTERM', () => {
    void handleShutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    void handleShutdown('SIGINT');
  });

  void startAsyncWorker()
    .then((started) => {
      runtime = started;
    })
    .catch((err) => {
      console.error(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          level: 'ERROR',
          evento: 'NOTIFICATION_WORKER_FATAL_STARTUP_ERROR',
          erro: sanitizarErroProvedor(err),
        }),
      );
      process.exit(1);
    });
}
