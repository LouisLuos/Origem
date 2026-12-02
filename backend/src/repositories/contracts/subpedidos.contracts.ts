import type { EnderecoEntregaSnapshot } from './pedidosPagamentos.contracts.js';

export type StatusLogisticoSubpedido =
  | 'AGUARDANDO_POSTAGEM'
  | 'POSTADO'
  | 'EM_TRANSITO'
  | 'ENTREGUE'
  | 'CANCELADO_POR_ATRASO'
  | 'EM_DISPUTA'
  | 'DEVOLUCAO_SOLICITADA';

export const SUBPEDIDO_ERROR_CODES = {
  SUBPEDIDO_NAO_ENCONTRADO: 'SUBPEDIDO_NAO_ENCONTRADO',
  GUIA_EMBALAGEM_FRAGIL_NAO_ACEITO: 'GUIA_EMBALAGEM_FRAGIL_NAO_ACEITO',
  SUBPEDIDO_STATUS_INVALIDO_ETIQUETA: 'SUBPEDIDO_STATUS_INVALIDO_ETIQUETA',
} as const;

export const GUIA_EMBALAGEM_FRAGIL_PASSOS: readonly string[] = [
  'Envolver cada peça de barro/cerâmica individualmente em pelo menos 3 camadas de plástico-bolha de bolhas grandes.',
  'Preencher integralmente os espaços vazios da caixa com papel kraft amassado ou flocos biodegradáveis, impedindo movimentação interna.',
  'Utilizar caixa de papelão onda dupla com folga mínima de 5 cm entre a peça e as paredes externas.',
  'Sinalizar externamente a embalagem como "FRÁGIL — ARTESANATO DE CERÂMICA" em faces opostas.',
] as const;

export interface ItemSubpedidoHistorico {
  readonly id: string;
  readonly subpedidoId: string;
  readonly pecaId: string;
  readonly tituloHistorico: string;
  readonly quantidade: number;
  readonly isFragilHistorico: boolean;
  readonly precoUnitarioHistorico: number;
  readonly comissaoPlataformaHistorica: number;
}

export interface SubpedidoDetalhado {
  readonly id: string;
  readonly pedidoId: string;
  readonly codigoPedido: string;
  readonly atelieId: string;
  readonly atelieNome: string;
  readonly valorPecasSubpedido: number;
  readonly valorFreteSubpedido: number;
  readonly valorTotalSubpedido: number;
  readonly contemPecaFragil: boolean;
  readonly guiaFragilAceito: boolean;
  readonly guiaFragilAceitoEm: string | null;
  readonly guiaFragilAceitoPorUsuarioId: string | null;
  readonly etiquetaCodigo: string | null;
  readonly etiquetaValorSeguro: number | null;
  readonly etiquetaEmitidaEm: string | null;
  readonly statusLogistico: StatusLogisticoSubpedido;
  readonly codigoRastreio: string | null;
  readonly dataLimitePostagem: string;
  readonly dataPostagem: string | null;
  readonly dataEntrega: string | null;
  readonly criadoEm: string;
  readonly enderecoEntrega: EnderecoEntregaSnapshot;
  readonly itens: readonly ItemSubpedidoHistorico[];
}

export interface EtiquetaEnvioEmitida {
  readonly subpedidoId: string;
  readonly pedidoId: string;
  readonly codigoPedido: string;
  readonly atelieId: string;
  readonly etiquetaCodigo: string;
  readonly emitidaEm: string;
  readonly declaracaoValorSeguroBrl: number;
  readonly seguroCargaAtivo: true;
  readonly contemPecaFragil: boolean;
  readonly guiaFragilAceito: boolean;
  readonly destinatario: EnderecoEntregaSnapshot;
  readonly totalItens: number;
}

export interface SubpedidoRepository {
  listarPorAtelie(atelieId: string): Promise<readonly SubpedidoDetalhado[]>;
  buscarPorIdENoAtelie(subpedidoId: string, atelieId: string): Promise<SubpedidoDetalhado | null>;
  registrarAceiteGuiaFragil(params: {
    readonly subpedidoId: string;
    readonly atelieId: string;
    readonly usuarioId: string;
    readonly aceitoEm: Date;
  }): Promise<SubpedidoDetalhado | null>;
  registrarEmissaoEtiqueta(params: {
    readonly subpedidoId: string;
    readonly atelieId: string;
    readonly etiquetaCodigo: string;
    readonly valorSeguroDecimal: string;
    readonly emitidaEm: Date;
  }): Promise<SubpedidoDetalhado | null>;
}
