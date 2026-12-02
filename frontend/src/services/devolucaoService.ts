import { apiRequest } from './api'

export type StatusLogisticoSubpedido =
  | 'AGUARDANDO_POSTAGEM'
  | 'POSTADO'
  | 'EM_TRANSITO'
  | 'ENTREGUE'
  | 'CANCELADO_POR_ATRASO'
  | 'EM_DISPUTA'
  | 'DEVOLUCAO_SOLICITADA'

export type StatusDevolucaoCdc =
  | 'SOLICITADA_AGUARDANDO_POSTAGEM'
  | 'EM_TRANSITO_REVERSO'
  | 'CONCLUIDA_ESTORNADA'

export interface ItemSubpedidoDevolucaoDto {
  readonly id: string
  readonly tituloHistorico: string
  readonly quantidade: number
  readonly precoUnitarioHistorico: number
}

export interface DevolucaoDetalhesDto {
  readonly status: StatusDevolucaoCdc
  readonly solicitadaEm: string | null
  readonly codigoPostagemReversa: string | null
  readonly prazoPostagemReversaEm: string | null
  readonly custoPostagemComprador: 0
  readonly transportadora: 'CORREIOS'
  readonly codigoRastreioReverso: string | null
  readonly retornoConfirmadoEm: string | null
  readonly repasseArtesaoCongelado: boolean
  readonly repasseArtesaoCancelado: boolean
  readonly valorEstornoIntegral: number | null
  readonly referenciaEstorno: string | null
  readonly observacaoComprador: string | null
}

export interface SubpedidoDevolucaoResumo {
  readonly subpedidoId: string
  readonly pedidoId: string
  readonly atelieId: string
  readonly atelieNome: string
  readonly valorPecasSubpedido: number
  readonly valorFreteSubpedido: number
  readonly valorTotalSubpedido: number
  readonly statusLogistico: StatusLogisticoSubpedido
  readonly dataEntrega: string | null
  readonly elegivelArrependimento: boolean
  readonly diasCorridosDesdeEntrega: number | null
  readonly diasRestantesArrependimento: number | null
  readonly prazoLimiteArrependimentoEm: string | null
  readonly motivoInelegibilidade: string | null
  readonly devolucao: DevolucaoDetalhesDto | null
  readonly itens: readonly ItemSubpedidoDevolucaoDto[]
}

export interface SolicitarDevolucaoResponse {
  readonly mensagem: string
  readonly dados: SubpedidoDevolucaoResumo
}

export async function listarMeusSubpedidosDevolucao(): Promise<readonly SubpedidoDevolucaoResumo[]> {
  const response = await apiRequest<{ dados: SubpedidoDevolucaoResumo[] }>(
    '/devolucoes/meus-subpedidos',
    { method: 'GET' },
    'Não foi possível carregar os subpedidos para devolução.',
  )
  return response.dados
}

export async function solicitarDevolucaoArrependimento(
  subpedidoId: string,
  observacao?: string,
): Promise<SolicitarDevolucaoResponse> {
  return apiRequest<SolicitarDevolucaoResponse>(
    `/devolucoes/subpedidos/${encodeURIComponent(subpedidoId)}/solicitar`,
    {
      method: 'POST',
      body: JSON.stringify(observacao?.trim() ? { observacao: observacao.trim() } : {}),
    },
    'Não foi possível registrar a solicitação de devolução por arrependimento.',
  )
}
