import crypto from 'node:crypto';
import type { StatusPagamento } from './contracts/pagamentoEnums.contracts.js';
import {
  PAGAMENTO_ERROR_CODES,
  PaymentGatewayError,
  compararSegredosTimingSafe,
  extrairHeaderSimples,
  normalizarUltimosDigitosCartao,
  type AmbienteGateway,
  type CriarPagamentoCartaoInput,
  type CriarPagamentoPixInput,
  type PaymentGatewayPort,
  type ResultadoCriacaoPagamentoGateway,
  type StatusPagamentoGatewayConsulta,
  type WebhookEventoNormalizado,
  type WebhookHttpInput,
} from './paymentGateway.contracts.js';

export const DEFAULT_LOCAL_SANDBOX_WEBHOOK_SECRET = 'origem-sandbox-webhook-local-dev';

export interface LocalSandboxGatewayConfig {
  readonly webhookSecret?: string;
  readonly ambiente?: AmbienteGateway;
}

interface LocalSandboxTransaction {
  readonly externalPaymentId: string;
  readonly pedidoId: string;
  readonly pagamentoId: string;
  readonly metodo: 'PIX' | 'CARTAO_CREDITO';
  readonly valorCentavos: number;
  readonly expiraEm: Date;
  status: StatusPagamento;
  gatewayStatusRaw: string;
  gatewayStatusDetail?: string;
  cartaoBandeira?: string;
  cartaoUltimosDigitos?: string;
  motivoRecusaSanitizado?: string;
}

function buildSandboxQrCodeSvgDataUrl(codigoPedido: string, valorCentavos: number): string {
  const valorFormatado = (valorCentavos / 100).toFixed(2).replace('.', ',');
  const hash = crypto.createHash('sha256').update(`${codigoPedido}:${valorCentavos}`).digest();
  const celulas: string[] = [];

  for (let row = 0; row < 11; row += 1) {
    for (let col = 0; col < 11; col += 1) {
      const canto =
        (row < 3 && col < 3) || (row < 3 && col >= 8) || (row >= 8 && col < 3);
      const byteIdx = (row * 11 + col) % hash.length;
      const ativo = canto || ((hash[byteIdx]! >> (col % 8)) & 1) === 1;
      if (ativo) {
        celulas.push(`<rect x="${18 + col * 14}" y="${14 + row * 14}" width="12" height="12" fill="#2c1d24"/>`);
      }
    }
  }

  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200">',
    '<rect width="200" height="200" fill="#ffffff"/>',
    ...celulas,
    `<text x="100" y="185" font-family="monospace" font-size="10" text-anchor="middle" fill="#8b3a2b">SANDBOX PIX R$ ${valorFormatado}</text>`,
    '</svg>',
  ].join('');

  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

function buildSandboxPixCopiaECola(input: CriarPagamentoPixInput, externalPaymentId: string): string {
  const valor = (input.valorCentavos / 100).toFixed(2);
  const sufixo = crypto
    .createHash('sha256')
    .update(`${externalPaymentId}:${input.codigoPedido}:${valor}`)
    .digest('hex')
    .slice(0, 16)
    .toUpperCase();

  return `00020126640014br.gov.bcb.pix0142sandbox.academico.origem/${externalPaymentId}520400005303986540${valor.length}${valor}5802BR5918ORIGEM SANDBOX PE6006RECIFE62140510${input.codigoPedido.replace(/[^A-Z0-9]/gi, '').slice(0, 10)}6304${sufixo.slice(0, 4)}`;
}

/**
 * Adaptador SANDBOX/MOCK local em memória para demonstração acadêmica da HU-10.
 * Simula geração de Pix com expiração casada à reserva, autorização/recusa de cartão tokenizado,
 * estorno/cancelamento e webhooks assinados por HMAC-SHA256 sem credenciais ou cobranças reais.
 *
 * ATENÇÃO: Uso estritamente acadêmico/local (proibido em produção).
 */
export class LocalSandboxPaymentGateway implements PaymentGatewayPort {
  public readonly nome = 'local_sandbox';
  public readonly ambiente: AmbienteGateway = 'sandbox';
  public readonly configurado = true;
  public readonly pixMinExpirationSeconds = 1;

  private readonly webhookSecret: string;
  private readonly transactions = new Map<string, LocalSandboxTransaction>();

  constructor(config?: LocalSandboxGatewayConfig) {
    this.webhookSecret = config?.webhookSecret?.trim() || DEFAULT_LOCAL_SANDBOX_WEBHOOK_SECRET;
  }

  async criarPagamentoPix(input: CriarPagamentoPixInput): Promise<ResultadoCriacaoPagamentoGateway> {
    const agora = input.agora ?? new Date();
    const expiresInSeconds = Math.floor((input.expiraEm.getTime() - agora.getTime()) / 1000);
    if (expiresInSeconds <= 0) {
      throw new PaymentGatewayError('A reserva já expirou antes da geração do Pix sandbox.', {
        codigo: PAGAMENTO_ERROR_CODES.RESERVA_EXPIRADA,
        statusHttp: 409,
        gateway: this.nome,
        transient: false,
        resultadoDesconhecido: false,
      });
    }

    const externalPaymentId = `sbx_pix_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    this.transactions.set(externalPaymentId, {
      externalPaymentId,
      pedidoId: input.pedidoId,
      pagamentoId: input.pagamentoId,
      metodo: 'PIX',
      valorCentavos: input.valorCentavos,
      expiraEm: input.expiraEm,
      status: 'PENDENTE',
      gatewayStatusRaw: 'sandbox_waiting_payment',
      gatewayStatusDetail: 'pix_sandbox_criado',
    });

    return {
      gateway: this.nome,
      ambiente: this.ambiente,
      metodo: 'PIX',
      externalPaymentId,
      status: 'PENDENTE',
      gatewayStatusRaw: 'sandbox_waiting_payment',
      gatewayStatusDetail: 'pix_sandbox_criado',
      pixCopiaECola: buildSandboxPixCopiaECola(input, externalPaymentId),
      pixQrCodeBase64: buildSandboxQrCodeSvgDataUrl(input.codigoPedido, input.valorCentavos),
      gatewayExpiraEm: input.expiraEm,
    };
  }

  async criarPagamentoCartao(input: CriarPagamentoCartaoInput): Promise<ResultadoCriacaoPagamentoGateway> {
    const ultimosDigitos = normalizarUltimosDigitosCartao(input.ultimosDigitos) ?? '1111';
    const bandeira = input.bandeira?.trim() || 'Visa';
    const externalPaymentId = `sbx_card_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

    const simularRecusa =
      /(recusa|recusado|decline|declined|fail|erro)/i.test(input.cardToken) ||
      ultimosDigitos === '0000' ||
      ultimosDigitos === '4000';
    const simularPendente = /(pendente|pending)/i.test(input.cardToken);

    const status: Extract<StatusPagamento, 'PENDENTE' | 'APROVADO' | 'RECUSADO'> = simularRecusa
      ? 'RECUSADO'
      : simularPendente
        ? 'PENDENTE'
        : 'APROVADO';

    const motivoRecusa = simularRecusa
      ? 'Transação recusada pela operadora simulada (sandbox acadêmico).'
      : undefined;

    this.transactions.set(externalPaymentId, {
      externalPaymentId,
      pedidoId: input.pedidoId,
      pagamentoId: input.pagamentoId,
      metodo: 'CARTAO_CREDITO',
      valorCentavos: input.valorCentavos,
      expiraEm: input.expiraEm,
      status,
      gatewayStatusRaw:
        status === 'APROVADO'
          ? 'sandbox_paid'
          : status === 'RECUSADO'
            ? 'sandbox_failed'
            : 'sandbox_pending',
      gatewayStatusDetail:
        status === 'APROVADO'
          ? 'card_sandbox_approved'
          : status === 'RECUSADO'
            ? 'card_sandbox_declined'
            : 'card_sandbox_pending',
      cartaoBandeira: bandeira,
      cartaoUltimosDigitos: ultimosDigitos,
      motivoRecusaSanitizado: motivoRecusa,
    });

    return {
      gateway: this.nome,
      ambiente: this.ambiente,
      metodo: 'CARTAO_CREDITO',
      externalPaymentId,
      status,
      gatewayStatusRaw:
        status === 'APROVADO'
          ? 'sandbox_paid'
          : status === 'RECUSADO'
            ? 'sandbox_failed'
            : 'sandbox_pending',
      gatewayStatusDetail:
        status === 'APROVADO'
          ? 'card_sandbox_approved'
          : status === 'RECUSADO'
            ? 'card_sandbox_declined'
            : 'card_sandbox_pending',
      cartaoBandeira: bandeira,
      cartaoUltimosDigitos: ultimosDigitos,
      erroSanitizado: motivoRecusa,
    };
  }

  async consultarPagamento(externalPaymentId: string): Promise<StatusPagamentoGatewayConsulta> {
    const tx = this.transactions.get(externalPaymentId);
    if (!tx) {
      throw new PaymentGatewayError(
        `Pagamento sandbox "${externalPaymentId}" não encontrado na memória local.`,
        {
          codigo: PAGAMENTO_ERROR_CODES.PAGAMENTO_NAO_LOCALIZADO,
          statusHttp: 404,
          gateway: this.nome,
          transient: false,
          resultadoDesconhecido: false,
        },
      );
    }

    return {
      gateway: this.nome,
      externalPaymentId: tx.externalPaymentId,
      status: tx.status,
      gatewayStatusRaw: tx.gatewayStatusRaw,
      gatewayStatusDetail: tx.gatewayStatusDetail,
      cartaoBandeira: tx.cartaoBandeira,
      cartaoUltimosDigitos: tx.cartaoUltimosDigitos,
      motivoRecusaSanitizado: tx.motivoRecusaSanitizado,
    };
  }

  async cancelarPagamento(externalPaymentId: string): Promise<void> {
    const tx = this.transactions.get(externalPaymentId);
    if (tx) {
      tx.status = 'CANCELADO';
      tx.gatewayStatusRaw = 'sandbox_cancelled';
      tx.gatewayStatusDetail = 'cancelled_in_sandbox';
    }
  }

  /**
   * Atualiza o estado de uma transação na memória do gateway sandbox para simular
   * aprovação, recusa, expiração ou estorno antes de disparar o webhook local assinado.
   */
  definirStatusSimulado(params: {
    readonly externalPaymentId: string;
    readonly pedidoId: string;
    readonly pagamentoId: string;
    readonly status: Extract<StatusPagamento, 'APROVADO' | 'RECUSADO' | 'EXPIRADO' | 'ESTORNADO'>;
    readonly motivo?: string;
  }): void {
    const existente = this.transactions.get(params.externalPaymentId);
    const motivoRecusa =
      params.status === 'RECUSADO'
        ? params.motivo?.trim() || 'Pagamento recusado em simulação acadêmica (sandbox).'
        : params.status === 'EXPIRADO'
          ? params.motivo?.trim() || 'Cobrança Pix expirada em simulação acadêmica (sandbox).'
          : params.status === 'ESTORNADO'
            ? params.motivo?.trim() || 'Estorno concluído em simulação acadêmica (sandbox).'
            : undefined;

    if (existente) {
      existente.status = params.status;
      existente.gatewayStatusRaw = `sandbox_${params.status.toLowerCase()}`;
      existente.gatewayStatusDetail = `simulated_${params.status.toLowerCase()}`;
      existente.motivoRecusaSanitizado = motivoRecusa;
      return;
    }

    // Se o servidor foi reiniciado entre o checkout e o webhook local, recria o registro em memória
    this.transactions.set(params.externalPaymentId, {
      externalPaymentId: params.externalPaymentId,
      pedidoId: params.pedidoId,
      pagamentoId: params.pagamentoId,
      metodo: params.externalPaymentId.startsWith('sbx_card_') ? 'CARTAO_CREDITO' : 'PIX',
      valorCentavos: 0,
      expiraEm: new Date(Date.now() + 15 * 60_000),
      status: params.status,
      gatewayStatusRaw: `sandbox_${params.status.toLowerCase()}`,
      gatewayStatusDetail: `simulated_${params.status.toLowerCase()}`,
      motivoRecusaSanitizado: motivoRecusa,
    });
  }

  /** Gera payload e assinatura HMAC-SHA256 válidos para envio ao endpoint real de webhook. */
  assinarPayloadWebhook(payload: Record<string, unknown>): {
    readonly rawBody: Buffer;
    readonly signatureHeader: string;
  } {
    const rawBody = Buffer.from(JSON.stringify(payload), 'utf8');
    const hex = crypto.createHmac('sha256', this.webhookSecret).update(rawBody).digest('hex');
    return {
      rawBody,
      signatureHeader: `sha256=${hex}`,
    };
  }

  validarEInterpretarWebhook(input: WebhookHttpInput): WebhookEventoNormalizado {
    const bodyObj = (input.body ?? {}) as {
      readonly eventoExternoId?: unknown;
      readonly tipoEvento?: unknown;
      readonly externalPaymentId?: unknown;
      readonly status?: unknown;
      readonly metadata?: {
        readonly pedidoId?: unknown;
        readonly pagamentoId?: unknown;
      };
    };

    const eventoExternoId =
      typeof bodyObj.eventoExternoId === 'string' ? bodyObj.eventoExternoId.trim() : undefined;
    const tipoEvento =
      typeof bodyObj.tipoEvento === 'string' ? bodyObj.tipoEvento.trim() : undefined;
    const externalPaymentId =
      typeof bodyObj.externalPaymentId === 'string' ? bodyObj.externalPaymentId.trim() : undefined;
    const pedidoIdMetadata =
      typeof bodyObj.metadata?.pedidoId === 'string' ? bodyObj.metadata.pedidoId.trim() : undefined;
    const pagamentoIdMetadata =
      typeof bodyObj.metadata?.pagamentoId === 'string'
        ? bodyObj.metadata.pagamentoId.trim()
        : undefined;

    const resumoPayload: Record<string, unknown> = {
      eventoExternoId: eventoExternoId ?? null,
      tipoEvento: tipoEvento ?? null,
      externalPaymentId: externalPaymentId ?? null,
      modo: 'local_sandbox',
    };

    const assinaturaHeader = extrairHeaderSimples(input.headers, 'x-origem-signature');
    let assinaturaValida = false;
    if (assinaturaHeader) {
      const esperadaHex = crypto
        .createHmac('sha256', this.webhookSecret)
        .update(input.rawBody)
        .digest('hex');
      const limpa = assinaturaHeader.replace(/^sha256=/i, '').toLowerCase();
      assinaturaValida = compararSegredosTimingSafe(limpa, esperadaHex);
    }

    return {
      gateway: this.nome,
      assinaturaValida,
      motivoAssinaturaInvalida: assinaturaValida
        ? undefined
        : 'Assinatura x-origem-signature inválida para local_sandbox.',
      eventoExternoId,
      tipoEvento,
      externalPaymentId,
      pedidoIdMetadata,
      pagamentoIdMetadata,
      statusSugerido:
        typeof bodyObj.status === 'string' ? (bodyObj.status as StatusPagamento) : undefined,
      resumoPayload,
    };
  }
}
