import { apiRequest } from './api'

export type StatusRepassePix =
  | 'RETIDO_EM_CUSTODIA'
  | 'CONGELADO_POR_DISPUTA'
  | 'LIQUIDADO_PIX'
  | 'CANCELADO'

export interface RepassePixItem {
  readonly id: string
  readonly subpedidoId: string
  readonly codigoPedido: string
  readonly atelieId: string
  readonly artesaoId: string
  readonly valorBrutoPecas: number
  readonly taxaComissaoPercentual: number
  readonly valorComissaoPlataforma: number
  readonly valorLiquidoArtesao: number
  readonly tipoChavePixSnapshot: string
  readonly status: StatusRepassePix
  readonly statusLogisticoSubpedido: string
  readonly dataEntregaConfirmada: string | null
  readonly dataPrevisaoLiberacao: string | null
  readonly idempotencyKey: string
  readonly codigoEndToEndBacen: string | null
  readonly liquidadoEm: string | null
  readonly motivoCongelamento: string | null
  readonly congeladoEm: string | null
  readonly criadoEm: string
}

export interface ExtratoRepassesAtelie {
  readonly resumo: {
    readonly totalRetidoCustodia: number
    readonly totalCongeladoDisputa: number
    readonly totalLiquidadoPix: number
    readonly totalComissaoPlataforma: number
    readonly quantidadeRepasses: number
  }
  readonly itens: readonly RepassePixItem[]
}

export const repassePixStatusLabels: Record<StatusRepassePix, string> = {
  RETIDO_EM_CUSTODIA: 'Retido em custódia (D+7)',
  CONGELADO_POR_DISPUTA: 'Congelado por disputa',
  LIQUIDADO_PIX: 'Liquidado via Pix',
  CANCELADO: 'Cancelado',
}

export const repassePixService = {
  async listarExtratoAtelie(atelieId: string): Promise<ExtratoRepassesAtelie> {
    const res = await apiRequest<{ dados: ExtratoRepassesAtelie }>(
      `/repasses/atelies/${encodeURIComponent(atelieId)}`,
      undefined,
      'Não foi possível carregar o extrato financeiro de repasses Pix.',
    )
    return res.dados
  },
}
