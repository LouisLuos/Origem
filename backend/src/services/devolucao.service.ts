import crypto from 'node:crypto';
import type { StatusDevolucaoCdc, StatusLogistico } from '../generated/prisma/enums.js';
import {
  PRAZO_ARREPENDIMENTO_DIAS,
  PRAZO_ARREPENDIMENTO_MS,
  PRAZO_POSTAGEM_REVERSA_MS,
  type CodigoPostagemReversaGerado,
  type DevolucaoRepository,
  type EstornoGatewayProvider,
  type EstornoIntegralProcessado,
  type GerarCodigoPostagemReversaInput,
  type ItemSubpedidoDevolucaoRecord,
  type LogisticaReversaProvider,
  type ProcessarEstornoIntegralInput,
  type SubpedidoDevolucaoRecord,
} from '../repositories/contracts/devolucoes.contracts.js';
import { prismaDevolucaoRepository } from '../repositories/prismaDevolucao.repository.js';
import { AppError } from '../utils/AppError.js';

export interface SubpedidoDevolucaoResumoDto {
  readonly subpedidoId: string;
  readonly pedidoId: string;
  readonly atelieId: string;
  readonly atelieNome: string;
  readonly valorPecasSubpedido: number;
  readonly valorFreteSubpedido: number;
  readonly valorTotalSubpedido: number;
  readonly statusLogistico: StatusLogistico;
  readonly dataEntrega: string | null;
  readonly elegivelArrependimento: boolean;
  readonly diasCorridosDesdeEntrega: number | null;
  readonly diasRestantesArrependimento: number | null;
  readonly prazoLimiteArrependimentoEm: string | null;
  readonly motivoInelegibilidade: string | null;
  readonly devolucao: {
    readonly status: StatusDevolucaoCdc;
    readonly solicitadaEm: string | null;
    readonly codigoPostagemReversa: string | null;
    readonly prazoPostagemReversaEm: string | null;
    readonly custoPostagemComprador: 0;
    readonly transportadora: 'CORREIOS';
    readonly codigoRastreioReverso: string | null;
    readonly retornoConfirmadoEm: string | null;
    readonly repasseArtesaoCongelado: boolean;
    readonly repasseArtesaoCancelado: boolean;
    readonly valorEstornoIntegral: number | null;
    readonly referenciaEstorno: string | null;
    readonly observacaoComprador: string | null;
  } | null;
  readonly itens: readonly ItemSubpedidoDevolucaoRecord[];
}

export interface SolicitarDevolucaoCommand {
  readonly subpedidoId: string;
  readonly usuarioId: string;
  readonly observacao: string | null;
}

export interface ConfirmarRetornoFisicoCommand {
  readonly subpedidoId: string;
  readonly usuarioId: string;
  readonly codigoRastreioReverso: string;
  readonly pacoteIntegro: boolean;
}

export interface DevolucaoServiceDeps {
  readonly repository?: DevolucaoRepository;
  readonly logisticaReversaProvider?: LogisticaReversaProvider;
  readonly estornoGatewayProvider?: EstornoGatewayProvider;
  readonly now?: () => Date;
}

/**
 * Adaptador padrão de logística reversa gratuita via Correios (CDC Art. 49).
 */
export class CorreiosLogisticaReversaAdapter implements LogisticaReversaProvider {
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
      prazoPostagemReversaEm: new Date(input.solicitadaEm.getTime() + PRAZO_POSTAGEM_REVERSA_MS),
      custoComprador: 0,
      transportadora: 'CORREIOS',
    };
  }
}

/**
 * Adaptador padrão de estorno integral (100%) no gateway de pagamento.
 */
export class OrigemEstornoGatewayAdapter implements EstornoGatewayProvider {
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

function montarResumoDto(
  record: SubpedidoDevolucaoRecord,
  agora: Date,
): SubpedidoDevolucaoResumoDto {
  let diasCorridosDesdeEntrega: number | null = null;
  let diasRestantesArrependimento: number | null = null;
  let prazoLimiteArrependimentoEm: string | null = null;
  let elegivelArrependimento = false;
  let motivoInelegibilidade: string | null = null;

  if (record.dataEntrega) {
    const diffMs = Math.max(0, agora.getTime() - record.dataEntrega.getTime());
    diasCorridosDesdeEntrega = Math.floor(diffMs / (24 * 60 * 60 * 1000));
    const prazoLimite = new Date(record.dataEntrega.getTime() + PRAZO_ARREPENDIMENTO_MS);
    prazoLimiteArrependimentoEm = prazoLimite.toISOString();

    if (record.devolucaoStatus !== null) {
      elegivelArrependimento = false;
      motivoInelegibilidade = 'Devolução por arrependimento já registrada para este subpedido.';
      diasRestantesArrependimento = 0;
    } else if (record.statusLogistico !== 'ENTREGUE') {
      elegivelArrependimento = false;
      motivoInelegibilidade = `Subpedido em status "${record.statusLogistico}" não está elegível para devolução por desistência.`;
      diasRestantesArrependimento = 0;
    } else if (diffMs > PRAZO_ARREPENDIMENTO_MS) {
      elegivelArrependimento = false;
      motivoInelegibilidade =
        'Prazo legal de 7 dias corridos para arrependimento (CDC Art. 49) expirado.';
      diasRestantesArrependimento = 0;
    } else {
      elegivelArrependimento = true;
      const restanteMs = Math.max(0, prazoLimite.getTime() - agora.getTime());
      diasRestantesArrependimento = Math.ceil(restanteMs / (24 * 60 * 60 * 1000));
    }
  } else if (record.devolucaoStatus === null) {
    motivoInelegibilidade =
      'O direito de arrependimento (7 dias) pode ser exercido após a confirmação de entrega.';
  }

  return {
    subpedidoId: record.id,
    pedidoId: record.pedidoId,
    atelieId: record.atelieId,
    atelieNome: record.atelieNome,
    valorPecasSubpedido: record.valorPecasSubpedido,
    valorFreteSubpedido: record.valorFreteSubpedido,
    valorTotalSubpedido: record.valorTotalSubpedido,
    statusLogistico: record.statusLogistico,
    dataEntrega: record.dataEntrega ? record.dataEntrega.toISOString() : null,
    elegivelArrependimento,
    diasCorridosDesdeEntrega,
    diasRestantesArrependimento,
    prazoLimiteArrependimentoEm,
    motivoInelegibilidade,
    devolucao: record.devolucaoStatus
      ? {
          status: record.devolucaoStatus,
          solicitadaEm: record.devolucaoSolicitadaEm
            ? record.devolucaoSolicitadaEm.toISOString()
            : null,
          codigoPostagemReversa: record.codigoPostagemReversa,
          prazoPostagemReversaEm: record.prazoPostagemReversaEm
            ? record.prazoPostagemReversaEm.toISOString()
            : null,
          custoPostagemComprador: 0,
          transportadora: 'CORREIOS',
          codigoRastreioReverso: record.codigoRastreioReverso,
          retornoConfirmadoEm: record.devolucaoRetornoConfirmadoEm
            ? record.devolucaoRetornoConfirmadoEm.toISOString()
            : null,
          repasseArtesaoCongelado: record.devolucaoRepasseCongelado,
          repasseArtesaoCancelado: record.devolucaoRepasseCancelado,
          valorEstornoIntegral: record.valorEstornoDevolucao,
          referenciaEstorno: record.referenciaEstornoDevolucao,
          observacaoComprador: record.devolucaoObservacaoComprador,
        }
      : null,
    itens: record.itens,
  };
}

export class DevolucaoService {
  private readonly repository: DevolucaoRepository;
  private readonly logisticaReversaProvider: LogisticaReversaProvider;
  private readonly estornoGatewayProvider: EstornoGatewayProvider;
  private readonly now: () => Date;

  constructor(deps: DevolucaoServiceDeps = {}) {
    this.repository = deps.repository ?? prismaDevolucaoRepository;
    this.logisticaReversaProvider =
      deps.logisticaReversaProvider ?? new CorreiosLogisticaReversaAdapter();
    this.estornoGatewayProvider =
      deps.estornoGatewayProvider ?? new OrigemEstornoGatewayAdapter();
    this.now = deps.now ?? (() => new Date());
  }

  async listarSubpedidosDoComprador(
    compradorId: string,
  ): Promise<readonly SubpedidoDevolucaoResumoDto[]> {
    const agora = this.now();
    const registros = await this.repository.listSubpedidosByComprador(compradorId);
    return registros.map((registro) => montarResumoDto(registro, agora));
  }

  async obterPorSubpedido(
    subpedidoId: string,
    usuarioId: string,
  ): Promise<SubpedidoDevolucaoResumoDto> {
    const registro = await this.repository.findSubpedidoById(subpedidoId);
    if (!registro) {
      throw new AppError('Subpedido não encontrado.', 404, 'SUBPEDIDO_NAO_ENCONTRADO');
    }

    if (registro.compradorId !== usuarioId) {
      const papel = await this.repository.findPapelUsuario(usuarioId);
      if (papel !== 'ADMIN') {
        throw new AppError(
          'Você não tem permissão para consultar este subpedido.',
          403,
          'ACESSO_NEGADO_DEVOLUCAO',
        );
      }
    }

    return montarResumoDto(registro, this.now());
  }

  /**
   * Cenários 1 e 2 da HU-16 (CDC Art. 49):
   * - Até 7 dias corridos da entrega: aprova automaticamente, gera código pré-pago Correios e congela repasse.
   * - Mais de 7 dias corridos da entrega: bloqueia com HTTP 422 (PRAZO_7_DIAS_CDC_EXPIRADO).
   */
  async solicitarDevolucaoPorArrependimento(
    command: SolicitarDevolucaoCommand,
  ): Promise<SubpedidoDevolucaoResumoDto> {
    const registro = await this.repository.findSubpedidoById(command.subpedidoId);
    if (!registro) {
      throw new AppError('Subpedido não encontrado.', 404, 'SUBPEDIDO_NAO_ENCONTRADO');
    }

    if (registro.compradorId !== command.usuarioId) {
      throw new AppError(
        'Apenas o comprador titular do pedido pode solicitar devolução por arrependimento.',
        403,
        'COMPRADOR_NAO_TITULAR',
      );
    }

    if (registro.devolucaoStatus !== null || registro.statusLogistico === 'DEVOLUCAO_SOLICITADA') {
      throw new AppError(
        'Já existe uma solicitação de devolução registrada para este subpedido.',
        409,
        'DEVOLUCAO_JA_SOLICITADA',
      );
    }

    if (registro.statusLogistico !== 'ENTREGUE' || !registro.dataEntrega) {
      throw new AppError(
        'O direito de arrependimento (CDC Art. 49) só pode ser solicitado para subpedidos já entregues.',
        422,
        'SUBPEDIDO_NAO_ENTREGUE',
      );
    }

    const agora = this.now();
    const tempoDecorridoMs = agora.getTime() - registro.dataEntrega.getTime();
    if (tempoDecorridoMs > PRAZO_ARREPENDIMENTO_MS) {
      throw new AppError(
        `Prazo legal de ${PRAZO_ARREPENDIMENTO_DIAS} dias corridos para arrependimento (CDC Art. 49) expirado.`,
        422,
        'PRAZO_7_DIAS_CDC_EXPIRADO',
      );
    }

    const postagemReversa = await this.logisticaReversaProvider.gerarCodigoPostagemPrePago({
      subpedidoId: registro.id,
      pedidoId: registro.pedidoId,
      atelieId: registro.atelieId,
      solicitadaEm: agora,
    });

    const atualizado = await this.repository.registrarSolicitacaoDevolucao({
      subpedidoId: registro.id,
      solicitadaEm: agora,
      codigoPostagemReversa: postagemReversa.codigoPostagemReversa,
      prazoPostagemReversaEm: postagemReversa.prazoPostagemReversaEm,
      observacaoComprador: command.observacao,
    });

    return montarResumoDto(atualizado, agora);
  }

  /**
   * Cenário 3 da HU-16:
   * - Quando o rastreamento reverso confirma o retorno íntegro do pacote,
   *   emite estorno integral (100%) ao comprador e cancela definitivamente o repasse ao artesão.
   */
  async confirmarRetornoFisicoEEstornar(
    command: ConfirmarRetornoFisicoCommand,
  ): Promise<SubpedidoDevolucaoResumoDto> {
    const papel = await this.repository.findPapelUsuario(command.usuarioId);
    if (papel !== 'ADMIN') {
      throw new AppError(
        'Apenas a administração da plataforma pode confirmar o retorno físico e concluir o estorno.',
        403,
        'PERMISSAO_ADMIN_OBRIGATORIA',
      );
    }

    const registro = await this.repository.findSubpedidoById(command.subpedidoId);
    if (!registro) {
      throw new AppError('Subpedido não encontrado.', 404, 'SUBPEDIDO_NAO_ENCONTRADO');
    }

    if (registro.devolucaoStatus === 'CONCLUIDA_ESTORNADA') {
      throw new AppError(
        'O estorno integral desta devolução já foi processado.',
        409,
        'DEVOLUCAO_JA_ESTORNADA',
      );
    }

    if (
      registro.devolucaoStatus !== 'SOLICITADA_AGUARDANDO_POSTAGEM' &&
      registro.devolucaoStatus !== 'EM_TRANSITO_REVERSO'
    ) {
      throw new AppError(
        'Não há devolução por arrependimento ativa aguardando retorno físico para este subpedido.',
        422,
        'DEVOLUCAO_NAO_ATIVA',
      );
    }

    if (!command.pacoteIntegro) {
      throw new AppError(
        'O estorno automático integral exige confirmação de que o pacote retornou íntegro.',
        422,
        'PACOTE_NAO_INTEGRO',
      );
    }

    const estorno = await this.estornoGatewayProvider.processarEstornoIntegral({
      subpedidoId: registro.id,
      pedidoId: registro.pedidoId,
      compradorId: registro.compradorId,
      valorIntegral: registro.valorTotalSubpedido,
    });

    const agora = this.now();
    const atualizado = await this.repository.registrarRetornoEEstorno({
      subpedidoId: registro.id,
      retornoConfirmadoEm: agora,
      codigoRastreioReverso: command.codigoRastreioReverso,
      valorEstornoDevolucao: estorno.valorEstornado,
      referenciaEstornoDevolucao: estorno.referenciaEstorno,
    });

    return montarResumoDto(atualizado, agora);
  }
}

export const devolucaoService = new DevolucaoService();
