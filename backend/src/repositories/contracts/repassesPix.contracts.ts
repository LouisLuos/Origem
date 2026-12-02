/**
 * Contratos de domínio e portas para custódia preventiva pós-entrega (D+7)
 * e liquidação automatizada via Pix (HU-14 / TC13).
 */

export const DIAS_CUSTODIA_POS_ENTREGA = 7;
export const JANELA_CUSTODIA_D7_MS = DIAS_CUSTODIA_POS_ENTREGA * 24 * 60 * 60 * 1000;
export const TAXA_COMISSAO_PADRAO_PERCENTUAL = 12;

export const REPASSE_ERROR_CODES = {
  SUBPEDIDO_NAO_ENCONTRADO: 'SUBPEDIDO_NAO_ENCONTRADO',
  REPASSE_NAO_ENCONTRADO: 'REPASSE_NAO_ENCONTRADO',
  REPASSE_JA_LIQUIDADO: 'REPASSE_JA_LIQUIDADO',
  REPASSE_CONGELADO_POR_DISPUTA: 'REPASSE_CONGELADO_POR_DISPUTA',
  CHAVE_PIX_ARTESAO_AUSENTE: 'CHAVE_PIX_ARTESAO_AUSENTE',
  ACESSO_NEGADO_ADMIN: 'ACESSO_NEGADO_ADMIN',
} as const;

export type StatusRepassePixDominio =
  | 'RETIDO_EM_CUSTODIA'
  | 'CONGELADO_POR_DISPUTA'
  | 'LIQUIDADO_PIX'
  | 'CANCELADO';

export interface SubpedidoParaRepasse {
  readonly id: string;
  readonly pedidoId: string;
  readonly codigoPedido: string;
  readonly atelieId: string;
  readonly artesaoId: string;
  readonly valorPecasSubpedido: number;
  readonly comissaoTotalItens: number;
  readonly statusLogistico: string;
  readonly dataEntrega: Date | null;
  readonly tipoChavePixArtesao: string;
  readonly chavePixCriptografadaArtesao: string;
}

export interface RepassePixPersistido {
  readonly id: string;
  readonly subpedidoId: string;
  readonly codigoPedido: string;
  readonly atelieId: string;
  readonly artesaoId: string;
  readonly valorBrutoPecas: number;
  readonly taxaComissaoPercentual: number;
  readonly valorComissaoPlataforma: number;
  readonly valorLiquidoArtesao: number;
  readonly tipoChavePixSnapshot: string;
  readonly chavePixCriptografadaSnapshot: string;
  readonly status: StatusRepassePixDominio;
  readonly statusLogisticoSubpedido: string;
  readonly dataEntregaConfirmada: Date | null;
  readonly dataPrevisaoLiberacao: Date | null;
  readonly idempotencyKey: string;
  readonly codigoEndToEndBacen: string | null;
  readonly liquidadoEm: Date | null;
  readonly motivoCongelamento: string | null;
  readonly congeladoEm: Date | null;
  readonly criadoEm: Date;
}

export interface CriarRepasseCustodiaRepoInput {
  readonly subpedidoId: string;
  readonly atelieId: string;
  readonly artesaoId: string;
  readonly valorBrutoPecas: number;
  readonly taxaComissaoPercentual: number;
  readonly valorComissaoPlataforma: number;
  readonly valorLiquidoArtesao: number;
  readonly tipoChavePixSnapshot: string;
  readonly chavePixCriptografadaSnapshot: string;
  readonly idempotencyKey: string;
}

export interface PixTransferenciaInput {
  readonly idempotencyKey: string;
  readonly repasseId: string;
  readonly valorLiquidoReais: number;
  readonly tipoChavePix: string;
  readonly chavePixCriptografada: string;
}

export interface PixTransferenciaResultado {
  readonly codigoEndToEndBacen: string;
  readonly liquidadoEm: Date;
}

/**
 * Porta desacoplada para execução de transferência Pix no PSP/BACEN (Idempotency-Key obrigatória).
 */
export interface PixTransferenciaProvider {
  transferir(input: PixTransferenciaInput): Promise<PixTransferenciaResultado>;
}

export interface RepassePixRepository {
  buscarSubpedidoComArtesao(subpedidoId: string): Promise<SubpedidoParaRepasse | null>;
  buscarRepassePorSubpedido(subpedidoId: string): Promise<RepassePixPersistido | null>;
  criarRepasseEmCustodia(input: CriarRepasseCustodiaRepoInput): Promise<RepassePixPersistido>;
  registrarEntregaEPrevisaoD7(
    subpedidoId: string,
    dataEntrega: Date,
    dataPrevisaoLiberacao: Date,
  ): Promise<RepassePixPersistido>;
  congelarRepassePorDisputa(
    subpedidoId: string,
    motivo: string,
    congeladoEm: Date,
  ): Promise<RepassePixPersistido>;
  listarRepassesElegiveisLiquidacao(referencia: Date): Promise<RepassePixPersistido[]>;
  marcarLiquidadoPix(
    repasseId: string,
    codigoEndToEndBacen: string,
    liquidadoEm: Date,
  ): Promise<RepassePixPersistido>;
  listarRepassesDoAtelie(atelieId: string): Promise<RepassePixPersistido[]>;
  usuarioEhAdministrador(usuarioId: string): Promise<boolean>;
}
