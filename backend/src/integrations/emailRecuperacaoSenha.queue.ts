import { pingRedis } from '../cache/redis.client.js';
import { env } from '../config/env.js';
import { createNotificationProducer } from '../queues/notification.queue.js';
import type { EnvioEmailRecuperacao } from '../repositories/contracts/hu02.contracts.js';
import { prismaNotificacaoLogRepository } from '../repositories/prismaNotificacaoLog.repository.js';
import { localSandboxEmailRecuperacaoQueue } from './localSandboxRecuperacaoSenha.adapter.js';

/** Enfileira o e-mail de recuperação na fila de notificações da HU-17 (worker separado). */
export const filaEmailRecuperacaoSenha: EnvioEmailRecuperacao = {
  async enfileirar({ recuperacaoId, usuario, urlRedefinicao, validadeMinutos }) {
    if (!(await pingRedis())) {
      throw new Error('Fila de notificações indisponível: Redis não respondeu.');
    }

    const producer = createNotificationProducer({ logRepository: prismaNotificacaoLogRepository });
    try {
      await producer.enfileirar({
        eventoOrigem: 'RECUPERACAO_SENHA_SOLICITADA',
        canal: 'EMAIL',
        destinatarioReal: usuario.email,
        usuarioId: usuario.id,
        idempotencyKey: `recuperacao_senha_${recuperacaoId}`,
        payloadTemplate: {
          template: 'RECUPERACAO_SENHA',
          dados: { nome: usuario.nome, urlRedefinicao, validadeMinutos },
        },
      });
    } finally {
      await producer.fechar();
    }
  },
};

/**
 * Seleciona o canal de envio de recuperação conforme o ambiente:
 * - `EMAIL_PROVIDER=local_sandbox` (fora de produção): fila/e-mail STUB acadêmico em memória;
 * - demais casos: fila BullMQ/Redis oficial da HU-17.
 */
export function createEnvioEmailRecuperacaoFromEnv(
  config: Partial<{
    NODE_ENV: 'development' | 'production' | 'test';
    EMAIL_PROVIDER: 'disabled' | 'smtp' | 'http_webhook' | 'local_sandbox';
  }> = env,
): EnvioEmailRecuperacao {
  const nodeEnv = config.NODE_ENV ?? env.NODE_ENV;
  const provider = config.EMAIL_PROVIDER ?? env.EMAIL_PROVIDER ?? 'disabled';
  if (provider === 'local_sandbox' && nodeEnv !== 'production') {
    return localSandboxEmailRecuperacaoQueue;
  }
  return filaEmailRecuperacaoSenha;
}
