import type { PapelUsuario, StatusDevolucaoCdc, StatusLogistico } from '../../generated/prisma/enums.js';

export const PRAZO_ARREPENDIMENTO_DIAS = 7;
export const PRAZO_ARREPENDIMENTO_MS = PRAZO_ARREPENDIMENTO_DIAS * 24 * 60 * 60 * 1000;
export const PRAZO_POSTAGEM_REVERSA_DIAS = 10;
export const PRAZO_POSTAGEM_REVERSA_MS = PRAZO_POSTAGEM_REVERSA_DIAS * 24 * 60 * 60 * 1000;

export interface ItemSubpedidoDevolucaoRecord {
  readonly id: string;
  readonly tituloHistorico: string;
  readonly quantidade: number;
  readonly precoUnitarioHistorico: number;
}

export interface SubpedidoDevolucaoRecord {
  readonly id: string;
  readonly pedidoId: string;
  readonly compradorId: string;
  readonly atelieId: string;
  readonly atelieNome: string;
  readonly valorPecasSubpedido: number;
  readonly valorFreteSubpedido: number;
  readonly valorTotalSubpedido: number;
  readonly statusLogistico: StatusLogistico;
  readonly dataEntrega: Date | null;
  readonly devolucaoStatus: StatusDevolucaoCdc | null;
  readonly devolucaoSolicitadaEm: Date | null;
  readonly codigoPostagemReversa: string | null;
  readonly prazoPostagemReversaEm: Date | null;
  readonly codigoRastreioReverso: string | null;
  readonly devolucaoRetornoConfirmadoEm: Date | null;
  readonly devolucaoRepasseCongelado: boolean;
  readonly devolucaoRepasseCancelado: boolean;
  readonly valorEstornoDevolucao: number | null;
  readonly referenciaEstornoDevolucao: string | null;
  readonly devolucaoObservacaoComprador: string | null;
  readonly criadoEm: Date;
  readonly itens: readonly ItemSubpedidoDevolucaoRecord[];
}

export interface RegistrarSolicitacaoDevolucaoInput {
  readonly subpedidoId: string;
  readonly solicitadaEm: Date;
  readonly codigoPostagemReversa: string;
  readonly prazoPostagemReversaEm: Date;
  readonly observacaoComprador: string | null;
}

export interface RegistrarRetornoEstornoDevolucaoInput {
  readonly subpedidoId: string;
  readonly retornoConfirmadoEm: Date;
  readonly codigoRastreioReverso: string;
  readonly valorEstornoDevolucao: number;
  readonly referenciaEstornoDevolucao: string;
}

export interface GerarCodigoPostagemReversaInput {
  readonly subpedidoId: string;
  readonly pedidoId: string;
  readonly atelieId: string;
  readonly solicitadaEm: Date;
}

export interface CodigoPostagemReversaGerado {
  readonly codigoPostagemReversa: string;
  readonly prazoPostagemReversaEm: Date;
  readonly custoComprador: 0;
  readonly transportadora: 'CORREIOS';
}

export interface LogisticaReversaProvider {
  gerarCodigoPostagemPrePago(
    input: GerarCodigoPostagemReversaInput,
  ): Promise<CodigoPostagemReversaGerado>;
}

export interface ProcessarEstornoIntegralInput {
  readonly subpedidoId: string;
  readonly pedidoId: string;
  readonly compradorId: string;
  readonly valorIntegral: number;
}

export interface EstornoIntegralProcessado {
  readonly referenciaEstorno: string;
  readonly valorEstornado: number;
  readonly percentualReembolso: 100;
}

export interface EstornoGatewayProvider {
  processarEstornoIntegral(
    input: ProcessarEstornoIntegralInput,
  ): Promise<EstornoIntegralProcessado>;
}

export interface DevolucaoRepository {
  findSubpedidoById(subpedidoId: string): Promise<SubpedidoDevolucaoRecord | null>;
  listSubpedidosByComprador(compradorId: string): Promise<readonly SubpedidoDevolucaoRecord[]>;
  findPapelUsuario(usuarioId: string): Promise<PapelUsuario | null>;
  registrarSolicitacaoDevolucao(
    input: RegistrarSolicitacaoDevolucaoInput,
  ): Promise<SubpedidoDevolucaoRecord>;
  registrarRetornoEEstorno(
    input: RegistrarRetornoEstornoDevolucaoInput,
  ): Promise<SubpedidoDevolucaoRecord>;
}
