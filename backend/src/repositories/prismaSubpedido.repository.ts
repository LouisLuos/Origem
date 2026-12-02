import { prisma } from '../config/database.js';
import { centavosParaNumero, decimalParaCentavos } from '../utils/dinheiro.util.js';
import { isUuid } from '../utils/uuid.util.js';
import type { EnderecoEntregaSnapshot } from './contracts/pedidosPagamentos.contracts.js';
import type {
  StatusLogisticoSubpedido,
  SubpedidoDetalhado,
  SubpedidoRepository,
} from './contracts/subpedidos.contracts.js';

const includeSubpedidoDetalhado = {
  pedido: {
    select: {
      codigoPedido: true,
      enderecoEntregaSnapshot: true,
    },
  },
  atelie: {
    select: {
      nomeComercial: true,
    },
  },
  itens: {
    orderBy: { criadoEm: 'asc' as const },
  },
} as const;

type SubpedidoPrismaRow = {
  id: string;
  pedidoId: string;
  atelieId: string;
  valorPecasSubpedido: { toString(): string };
  valorFreteSubpedido: { toString(): string };
  valorTotalSubpedido: { toString(): string };
  contemPecaFragil: boolean;
  guiaFragilAceito: boolean;
  guiaFragilAceitoEm: Date | null;
  guiaFragilAceitoPorUsuarioId: string | null;
  etiquetaCodigo: string | null;
  etiquetaValorSeguro: { toString(): string } | null;
  etiquetaEmitidaEm: Date | null;
  statusLogistico: string;
  codigoRastreio: string | null;
  dataLimitePostagem: Date;
  dataPostagem: Date | null;
  dataEntrega: Date | null;
  criadoEm: Date;
  pedido: {
    codigoPedido: string;
    enderecoEntregaSnapshot: unknown;
  };
  atelie: {
    nomeComercial: string;
  };
  itens: Array<{
    id: string;
    subpedidoId: string;
    pecaId: string;
    tituloHistorico: string;
    quantidade: number;
    isFragilHistorico: boolean;
    precoUnitarioHistorico: { toString(): string };
    comissaoPlataformaHistorica: { toString(): string };
  }>;
};

function mapSubpedido(row: SubpedidoPrismaRow): SubpedidoDetalhado {
  return {
    id: row.id,
    pedidoId: row.pedidoId,
    codigoPedido: row.pedido.codigoPedido,
    atelieId: row.atelieId,
    atelieNome: row.atelie.nomeComercial,
    valorPecasSubpedido: centavosParaNumero(decimalParaCentavos(row.valorPecasSubpedido)),
    valorFreteSubpedido: centavosParaNumero(decimalParaCentavos(row.valorFreteSubpedido)),
    valorTotalSubpedido: centavosParaNumero(decimalParaCentavos(row.valorTotalSubpedido)),
    contemPecaFragil: row.contemPecaFragil,
    guiaFragilAceito: row.guiaFragilAceito,
    guiaFragilAceitoEm: row.guiaFragilAceitoEm ? row.guiaFragilAceitoEm.toISOString() : null,
    guiaFragilAceitoPorUsuarioId: row.guiaFragilAceitoPorUsuarioId,
    etiquetaCodigo: row.etiquetaCodigo,
    etiquetaValorSeguro: row.etiquetaValorSeguro
      ? centavosParaNumero(decimalParaCentavos(row.etiquetaValorSeguro))
      : null,
    etiquetaEmitidaEm: row.etiquetaEmitidaEm ? row.etiquetaEmitidaEm.toISOString() : null,
    statusLogistico: row.statusLogistico as StatusLogisticoSubpedido,
    codigoRastreio: row.codigoRastreio,
    dataLimitePostagem: row.dataLimitePostagem.toISOString(),
    dataPostagem: row.dataPostagem ? row.dataPostagem.toISOString() : null,
    dataEntrega: row.dataEntrega ? row.dataEntrega.toISOString() : null,
    criadoEm: row.criadoEm.toISOString(),
    enderecoEntrega: row.pedido.enderecoEntregaSnapshot as unknown as EnderecoEntregaSnapshot,
    itens: row.itens.map((item) => ({
      id: item.id,
      subpedidoId: item.subpedidoId,
      pecaId: item.pecaId,
      tituloHistorico: item.tituloHistorico,
      quantidade: item.quantidade,
      isFragilHistorico: item.isFragilHistorico,
      precoUnitarioHistorico: centavosParaNumero(decimalParaCentavos(item.precoUnitarioHistorico)),
      comissaoPlataformaHistorica: centavosParaNumero(
        decimalParaCentavos(item.comissaoPlataformaHistorica),
      ),
    })),
  };
}

export const prismaSubpedidoRepository: SubpedidoRepository = {
  async listarPorAtelie(atelieId: string): Promise<readonly SubpedidoDetalhado[]> {
    if (!isUuid(atelieId)) return [];
    const rows = await prisma.subpedido.findMany({
      where: { atelieId },
      include: includeSubpedidoDetalhado,
      orderBy: { criadoEm: 'desc' },
    });
    return rows.map(mapSubpedido);
  },

  async buscarPorIdENoAtelie(
    subpedidoId: string,
    atelieId: string,
  ): Promise<SubpedidoDetalhado | null> {
    if (!isUuid(subpedidoId) || !isUuid(atelieId)) return null;
    const row = await prisma.subpedido.findFirst({
      where: { id: subpedidoId, atelieId },
      include: includeSubpedidoDetalhado,
    });
    return row ? mapSubpedido(row) : null;
  },

  async registrarAceiteGuiaFragil(params): Promise<SubpedidoDetalhado | null> {
    if (!isUuid(params.subpedidoId) || !isUuid(params.atelieId)) return null;
    const { count } = await prisma.subpedido.updateMany({
      where: { id: params.subpedidoId, atelieId: params.atelieId },
      data: {
        guiaFragilAceito: true,
        guiaFragilAceitoEm: params.aceitoEm,
        guiaFragilAceitoPorUsuarioId: isUuid(params.usuarioId) ? params.usuarioId : null,
        atualizadoEm: params.aceitoEm,
      },
    });
    if (count === 0) return null;
    return this.buscarPorIdENoAtelie(params.subpedidoId, params.atelieId);
  },

  async registrarEmissaoEtiqueta(params): Promise<SubpedidoDetalhado | null> {
    if (!isUuid(params.subpedidoId) || !isUuid(params.atelieId)) return null;
    const { count } = await prisma.subpedido.updateMany({
      where: { id: params.subpedidoId, atelieId: params.atelieId },
      data: {
        etiquetaCodigo: params.etiquetaCodigo,
        etiquetaValorSeguro: params.valorSeguroDecimal,
        etiquetaEmitidaEm: params.emitidaEm,
        atualizadoEm: params.emitidaEm,
      },
    });
    if (count === 0) return null;
    return this.buscarPorIdENoAtelie(params.subpedidoId, params.atelieId);
  },
};
