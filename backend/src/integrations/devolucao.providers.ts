import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import { executarHttpGatewayJson } from './paymentGateway.contracts.js';
import type {
  CodigoPostagemReversaGerado,
  EstornoGatewayProvider,
  EstornoIntegralProcessado,
  GerarCodigoPostagemReversaInput,
  LogisticaReversaProvider,
  ProcessarEstornoIntegralInput,
} from '../repositories/contracts/devolucoes.contracts.js';

export type DevolucaoProviderMode = 'disabled' | 'http_webhook' | 'local_sandbox';

export interface DevolucaoProvidersEnvSubset {
  readonly NODE_ENV?: 'development' | 'production' | 'test';
  readonly DEVOLUCAO_LOGISTICA_PROVIDER?: DevolucaoProviderMode;
  readonly DEVOLUCAO_LOGISTICA_HTTP_ENDPOINT?: string;
  readonly DEVOLUCAO_LOGISTICA_HTTP_API_KEY?: string;
  readonly DEVOLUCAO_LOGISTICA_TIMEOUT_MS?: number;
  readonly DEVOLUCAO_ESTORNO_PROVIDER?: DevolucaoProviderMode;
  readonly DEVOLUCAO_ESTORNO_HTTP_ENDPOINT?: string;
  readonly DEVOLUCAO_ESTORNO_HTTP_API_KEY?: string;
  readonly DEVOLUCAO_ESTORNO_TIMEOUT_MS?: number;
}

export class LocalCorreiosReversaProvider implements LogisticaReversaProvider {
  async gerarCodigoPostagemPrePago(
    input: GerarCodigoPostagemReversaInput,
  ): Promise<CodigoPostagemReversaGerado> {
    const sufixo = crypto
      .createHash('sha256')
      .update(`${input.subpedidoId}:${input.pedidoId}:${input.solicitadaEm.toISOString()}`)
      .digest('hex')
      .slice(0, 10)
      .toUpperCase();

    return {
      codigoPostagemReversa: `COR-REV-${sufixo}`,
      prazoPostagemReversaEm: new Date(input.solicitadaEm.getTime() + 10 * 24 * 60 * 60 * 1000),
      custoComprador: 0,
      transportadora: 'CORREIOS',
    };
  }
}

export class LocalEstornoGatewayProvider implements EstornoGatewayProvider {
  async processarEstornoIntegral(
    input: ProcessarEstornoIntegralInput,
  ): Promise<EstornoIntegralProcessado> {
    const sufixo = crypto
      .createHash('sha256')
      .update(`${input.subpedidoId}:${input.compradorId}:${input.valorIntegral.toFixed(2)}`)
      .digest('hex')
      .slice(0, 12)
      .toUpperCase();

    return {
      referenciaEstorno: `EST-CDC-${sufixo}`,
      valorEstornado: input.valorIntegral,
      percentualReembolso: 100,
    };
  }
}

export class HttpLogisticaReversaProvider implements LogisticaReversaProvider {
  constructor(
    private readonly endpoint: string,
    private readonly apiKey: string | undefined,
    private readonly timeoutMs: number,
  ) {}

  async gerarCodigoPostagemPrePago(
    input: GerarCodigoPostagemReversaInput,
  ): Promise<CodigoPostagemReversaGerado> {
    const { status, json } = await executarHttpGatewayJson({
      gateway: 'devolucao-logistica',
      method: 'POST',
      url: `${this.endpoint.replace(/\/+$/, '')}/reverse-labels`,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
        'Idempotency-Key': `dev-${input.subpedidoId}`,
      },
      timeoutMs: this.timeoutMs,
      body: {
        subpedidoId: input.subpedidoId,
        pedidoId: input.pedidoId,
        atelieId: input.atelieId,
        solicitadaEm: input.solicitadaEm.toISOString(),
      },
    });

    const data = json as {
      codigoPostagemReversa?: string;
      prazoPostagemReversaEm?: string;
    } | null;

    if (status >= 400 || !data?.codigoPostagemReversa || !data.prazoPostagemReversaEm) {
      throw new AppError(
        'O provedor de logística reversa não confirmou a emissão da postagem pré-paga.',
        status >= 500 ? 503 : 502,
        'LOGISTICA_REVERSA_INDISPONIVEL',
      );
    }

    const prazo = new Date(data.prazoPostagemReversaEm);
    if (Number.isNaN(prazo.getTime())) {
      throw new AppError(
        'O provedor de logística reversa retornou um prazo inválido.',
        502,
        'LOGISTICA_REVERSA_RESPOSTA_INVALIDA',
      );
    }

    return {
      codigoPostagemReversa: data.codigoPostagemReversa,
      prazoPostagemReversaEm: prazo,
      custoComprador: 0,
      transportadora: 'CORREIOS',
    };
  }
}

export class HttpEstornoGatewayProvider implements EstornoGatewayProvider {
  constructor(
    private readonly endpoint: string,
    private readonly apiKey: string | undefined,
    private readonly timeoutMs: number,
  ) {}

  async processarEstornoIntegral(
    input: ProcessarEstornoIntegralInput,
  ): Promise<EstornoIntegralProcessado> {
    const { status, json } = await executarHttpGatewayJson({
      gateway: 'devolucao-estorno',
      method: 'POST',
      url: `${this.endpoint.replace(/\/+$/, '')}/refunds`,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
        'Idempotency-Key': `refund-cdc-${input.subpedidoId}`,
      },
      timeoutMs: this.timeoutMs,
      body: {
        subpedidoId: input.subpedidoId,
        pedidoId: input.pedidoId,
        compradorId: input.compradorId,
        valorIntegral: input.valorIntegral,
        percentualReembolso: 100,
      },
    });

    const data = json as {
      referenciaEstorno?: string;
      valorEstornado?: number;
    } | null;

    if (status >= 400 || !data?.referenciaEstorno) {
      throw new AppError(
        'O gateway de pagamento não confirmou o estorno integral da devolução.',
        status >= 500 ? 503 : 502,
        'ESTORNO_INTEGRAL_INDISPONIVEL',
      );
    }

    return {
      referenciaEstorno: data.referenciaEstorno,
      valorEstornado:
        typeof data.valorEstornado === 'number' ? data.valorEstornado : input.valorIntegral,
      percentualReembolso: 100,
    };
  }
}

class UnconfiguredDevolucaoProvider {
  protected indisponivel(nome: string): never {
    throw new AppError(
      `Provedor ${nome} não configurado para a HU-16.`,
      503,
      'DEVOLUCAO_PROVEDOR_NAO_CONFIGURADO',
    );
  }
}

export class UnconfiguredLogisticaReversaProvider
  extends UnconfiguredDevolucaoProvider
  implements LogisticaReversaProvider
{
  async gerarCodigoPostagemPrePago(): Promise<CodigoPostagemReversaGerado> {
    return this.indisponivel('de logística reversa');
  }
}

export class UnconfiguredEstornoGatewayProvider
  extends UnconfiguredDevolucaoProvider
  implements EstornoGatewayProvider
{
  async processarEstornoIntegral(): Promise<EstornoIntegralProcessado> {
    return this.indisponivel('de estorno');
  }
}

export function createLogisticaReversaProviderFromEnv(
  config: DevolucaoProvidersEnvSubset = env,
): LogisticaReversaProvider {
  const mode = config.DEVOLUCAO_LOGISTICA_PROVIDER ?? (
    (config.NODE_ENV ?? env.NODE_ENV) === 'production' ? 'disabled' : 'local_sandbox'
  );
  if (mode === 'http_webhook' && config.DEVOLUCAO_LOGISTICA_HTTP_ENDPOINT) {
    return new HttpLogisticaReversaProvider(
      config.DEVOLUCAO_LOGISTICA_HTTP_ENDPOINT,
      config.DEVOLUCAO_LOGISTICA_HTTP_API_KEY,
      config.DEVOLUCAO_LOGISTICA_TIMEOUT_MS ?? 10_000,
    );
  }
  if (mode === 'local_sandbox' && (config.NODE_ENV ?? env.NODE_ENV) !== 'production') {
    return new LocalCorreiosReversaProvider();
  }
  return new UnconfiguredLogisticaReversaProvider();
}

export function createEstornoGatewayProviderFromEnv(
  config: DevolucaoProvidersEnvSubset = env,
): EstornoGatewayProvider {
  const mode = config.DEVOLUCAO_ESTORNO_PROVIDER ?? (
    (config.NODE_ENV ?? env.NODE_ENV) === 'production' ? 'disabled' : 'local_sandbox'
  );
  if (mode === 'http_webhook' && config.DEVOLUCAO_ESTORNO_HTTP_ENDPOINT) {
    return new HttpEstornoGatewayProvider(
      config.DEVOLUCAO_ESTORNO_HTTP_ENDPOINT,
      config.DEVOLUCAO_ESTORNO_HTTP_API_KEY,
      config.DEVOLUCAO_ESTORNO_TIMEOUT_MS ?? 10_000,
    );
  }
  if (mode === 'local_sandbox' && (config.NODE_ENV ?? env.NODE_ENV) !== 'production') {
    return new LocalEstornoGatewayProvider();
  }
  return new UnconfiguredEstornoGatewayProvider();
}
