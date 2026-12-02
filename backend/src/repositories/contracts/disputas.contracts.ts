/**
 * Contratos de domínio e porta de persistência para gestão de avarias em transporte (48h)
 * e arbitragem administrativa de sinistros (HU-15 / TC14).
 */

export const PRAZO_SINISTRO_TRANSPORTE_HORAS = 48;
export const PRAZO_SINISTRO_TRANSPORTE_MS = PRAZO_SINISTRO_TRANSPORTE_HORAS * 60 * 60 * 1000;

/** Mensagem normativa exigida pelo Cenário 2 (BDD) da HU-15. */
export const MENSAGEM_PRAZO_48H_EXPIRADO = 'Prazo de 48h para sinistro de transporte expirado';

export const DISPUTA_ERROR_CODES = {
  PRAZO_48H_EXPIRADO: 'PRAZO_48H_EXPIRADO',
  SUBPEDIDO_NAO_ENCONTRADO: 'SUBPEDIDO_NAO_ENCONTRADO',
  SUBPEDIDO_NAO_ENTREGUE: 'SUBPEDIDO_NAO_ENTREGUE',
  DISPUTA_JA_EXISTENTE: 'DISPUTA_JA_EXISTENTE',
  DISPUTA_NAO_ENCONTRADA: 'DISPUTA_NAO_ENCONTRADA',
  DISPUTA_JA_ARBITRADA: 'DISPUTA_JA_ARBITRADA',
  ACESSO_NEGADO_SUBPEDIDO: 'ACESSO_NEGADO_SUBPEDIDO',
  ACESSO_NEGADO_ADMIN: 'ACESSO_NEGADO_ADMIN',
  FOTOS_OBRIGATORIAS_INCOMPLETAS: 'FOTOS_OBRIGATORIAS_INCOMPLETAS',
} as const;

export type TipoFotoEvidenciaDisputa =
  | 'EMBALAGEM_EXTERNA'
  | 'ETIQUETA'
  | 'PECA_DANIFICADA';

export interface FotoEvidenciaDisputa {
  readonly tipo: TipoFotoEvidenciaDisputa;
  readonly url: string;
  readonly descricao?: string;
}

export type StatusDisputaDominio =
  | 'ABERTA'
  | 'EM_ANALISE'
  | 'RESOLVIDA_SEGURO_FAVORAVEL'
  | 'RESOLVIDA_REJEITADA';

export type StatusRepasseDominio =
  | 'RETIDO_EM_CUSTODIA'
  | 'CONGELADO_POR_DISPUTA'
  | 'LIBERADO_POS_SEGURO'
  | 'LIQUIDADO_PIX'
  | 'ESTORNADO';

export type DecisaoArbitragem = 'FAVORAVEL_SEGURO' | 'REJEITADA';

export interface SubpedidoParaDisputa {
  readonly id: string;
  readonly pedidoId: string;
  readonly codigoPedido: string;
  readonly compradorId: string;
  readonly atelieId: string;
  readonly nomeAtelie: string;
  readonly valorPecasSubpedido: number;
  readonly valorFreteSubpedido: number;
  readonly valorTotalSubpedido: number;
  readonly statusLogistico: string;
  readonly statusRepasse: StatusRepasseDominio;
  readonly dataEntrega: Date | null;
  readonly possuiDisputa: boolean;
}

export interface DisputaPersistida {
  readonly id: string;
  readonly subpedidoId: string;
  readonly codigoPedido: string;
  readonly nomeAtelie: string;
  readonly valorTotalSubpedido: number;
  readonly statusLogisticoSubpedido: string;
  readonly statusRepasseSubpedido: StatusRepasseDominio;
  readonly compradorId: string;
  readonly compradorNome: string;
  readonly motivo: string;
  readonly descricao: string;
  readonly fotosEvidencia: readonly FotoEvidenciaDisputa[];
  readonly status: StatusDisputaDominio;
  readonly prazoLimiteHoras: number;
  readonly abertaEm: Date;
  readonly dataEntregaSubpedido: Date | null;
  readonly laudoAdministrativo: string | null;
  readonly embalagemAdequada: boolean | null;
  readonly danoTransportadora: boolean | null;
  readonly arbitradaPorUsuarioId: string | null;
  readonly arbitradaEm: Date | null;
  readonly valorReembolsoComprador: number | null;
  readonly statusReembolsoGateway: string | null;
  readonly referenciaEstornoGateway: string | null;
  readonly cobertoPorSeguroCarga: boolean;
}

export interface CriarDisputaRepoInput {
  readonly subpedidoId: string;
  readonly compradorId: string;
  readonly motivo: string;
  readonly descricao: string;
  readonly fotosEvidencia: readonly FotoEvidenciaDisputa[];
  readonly abertaEm: Date;
}

export interface ArbitrarDisputaRepoInput {
  readonly disputaId: string;
  readonly subpedidoId: string;
  readonly administradorId: string;
  readonly statusDisputa: 'RESOLVIDA_SEGURO_FAVORAVEL' | 'RESOLVIDA_REJEITADA';
  readonly statusRepasseSubpedido: StatusRepasseDominio;
  readonly statusLogisticoSubpedido: 'EM_DISPUTA' | 'ENTREGUE';
  readonly laudoAdministrativo: string;
  readonly embalagemAdequada: boolean;
  readonly danoTransportadora: boolean;
  readonly valorReembolsoComprador: number;
  readonly statusReembolsoGateway: string;
  readonly referenciaEstornoGateway: string | null;
  readonly cobertoPorSeguroCarga: boolean;
  readonly arbitradaEm: Date;
}

export interface DisputaRepository {
  buscarSubpedidoPorId(subpedidoId: string): Promise<SubpedidoParaDisputa | null>;
  listarSubpedidosDoComprador(compradorId: string): Promise<SubpedidoParaDisputa[]>;
  criarDisputaECongelarRepasse(input: CriarDisputaRepoInput): Promise<DisputaPersistida>;
  buscarDisputaPorId(disputaId: string): Promise<DisputaPersistida | null>;
  listarDisputasDoComprador(compradorId: string): Promise<DisputaPersistida[]>;
  listarTodasDisputas(status?: StatusDisputaDominio): Promise<DisputaPersistida[]>;
  concluirArbitragem(input: ArbitrarDisputaRepoInput): Promise<DisputaPersistida>;
  usuarioEhAdministrador(usuarioId: string): Promise<boolean>;
}
