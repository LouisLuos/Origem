import { apiRequest } from './api'

export type TipoFotoEvidencia = 'EMBALAGEM_EXTERNA' | 'ETIQUETA' | 'PECA_DANIFICADA'

export type StatusDisputa =
  | 'ABERTA'
  | 'EM_ANALISE'
  | 'RESOLVIDA_SEGURO_FAVORAVEL'
  | 'RESOLVIDA_REJEITADA'

export type StatusRepasse =
  | 'RETIDO_EM_CUSTODIA'
  | 'CONGELADO_POR_DISPUTA'
  | 'LIBERADO_POS_SEGURO'
  | 'LIQUIDADO_PIX'
  | 'ESTORNADO'

export interface FotoEvidencia {
  readonly tipo: TipoFotoEvidencia
  readonly url: string
  readonly descricao?: string
}

export interface SubpedidoElegivelDisputa {
  readonly id: string
  readonly pedidoId: string
  readonly codigoPedido: string
  readonly nomeAtelie: string
  readonly valorTotalSubpedido: number
  readonly statusLogistico: string
  readonly statusRepasse: StatusRepasse
  readonly dataEntrega: string | null
  readonly possuiDisputa: boolean
  readonly elegivelAvaria48h: boolean
  readonly prazoExpiraEm: string | null
  readonly motivoInelegibilidade: string | null
}

export interface DisputaSinistro {
  readonly id: string
  readonly subpedidoId: string
  readonly codigoPedido: string
  readonly nomeAtelie: string
  readonly valorTotalSubpedido: number
  readonly statusLogisticoSubpedido: string
  readonly statusRepasseSubpedido: StatusRepasse
  readonly compradorId: string
  readonly compradorNome: string
  readonly motivo: string
  readonly descricao: string
  readonly fotosEvidencia: readonly FotoEvidencia[]
  readonly status: StatusDisputa
  readonly prazoLimiteHoras: number
  readonly abertaEm: string
  readonly dataEntregaSubpedido: string | null
  readonly laudoAdministrativo: string | null
  readonly embalagemAdequada: boolean | null
  readonly danoTransportadora: boolean | null
  readonly arbitradaPorUsuarioId: string | null
  readonly arbitradaEm: string | null
  readonly valorReembolsoComprador: number | null
  readonly statusReembolsoGateway: string | null
  readonly referenciaEstornoGateway: string | null
  readonly cobertoPorSeguroCarga: boolean
}

export interface AbrirDisputaInput {
  readonly subpedidoId: string
  readonly motivo: string
  readonly descricao: string
  readonly fotosEvidencia: readonly FotoEvidencia[]
}

export interface ArbitrarDisputaInput {
  readonly decisao: 'FAVORAVEL_SEGURO' | 'REJEITADA'
  readonly embalagemAdequada: boolean
  readonly danoTransportadora: boolean
  readonly laudoAdministrativo: string
}

export const disputaStatusLabels: Record<StatusDisputa, string> = {
  ABERTA: 'Aberta (aguardando arbitragem)',
  EM_ANALISE: 'Em análise pericial',
  RESOLVIDA_SEGURO_FAVORAVEL: 'Resolvida · Coberta pelo seguro',
  RESOLVIDA_REJEITADA: 'Resolvida · Improcedente',
}

export const repasseStatusLabels: Record<StatusRepasse, string> = {
  RETIDO_EM_CUSTODIA: 'Retido em custódia',
  CONGELADO_POR_DISPUTA: 'Congelado por disputa',
  LIBERADO_POS_SEGURO: 'Descongelado · Coberto pelo seguro',
  LIQUIDADO_PIX: 'Liquidado via Pix',
  ESTORNADO: 'Estornado',
}

export const disputaService = {
  async listarSubpedidosElegiveis(): Promise<SubpedidoElegivelDisputa[]> {
    const res = await apiRequest<{ dados: SubpedidoElegivelDisputa[] }>(
      '/disputas/subpedidos-elegiveis',
      undefined,
      'Não foi possível carregar os subpedidos para registro de avaria.',
    )
    return res.dados
  },

  async listarMinhasDisputas(): Promise<DisputaSinistro[]> {
    const res = await apiRequest<{ dados: DisputaSinistro[] }>(
      '/disputas',
      undefined,
      'Não foi possível carregar suas contestações de avaria.',
    )
    return res.dados
  },

  async abrirDisputa(input: AbrirDisputaInput): Promise<DisputaSinistro> {
    const res = await apiRequest<{ dados: DisputaSinistro }>(
      '/disputas',
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
      'Não foi possível registrar a avaria de transporte.',
    )
    return res.dados
  },

  async listarTodasAdmin(status?: StatusDisputa): Promise<DisputaSinistro[]> {
    const query = status ? `?status=${encodeURIComponent(status)}` : ''
    const res = await apiRequest<{ dados: DisputaSinistro[] }>(
      `/disputas/admin/todas${query}`,
      undefined,
      'Não foi possível carregar a fila administrativa de sinistros.',
    )
    return res.dados
  },

  async arbitrar(disputaId: string, input: ArbitrarDisputaInput): Promise<DisputaSinistro> {
    const res = await apiRequest<{ dados: DisputaSinistro }>(
      `/disputas/${encodeURIComponent(disputaId)}/arbitragem`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
      'Não foi possível concluir a arbitragem do sinistro.',
    )
    return res.dados
  },
}
