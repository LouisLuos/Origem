import type { Prisma } from '../generated/prisma/client.js';
import type { PapelUsuario } from '../generated/prisma/enums.js';
import { prisma } from '../config/database.js';
import type {
  DevolucaoRepository,
  RegistrarRetornoEstornoDevolucaoInput,
  RegistrarSolicitacaoDevolucaoInput,
  SubpedidoDevolucaoRecord,
} from './contracts/devolucoes.contracts.js';

const subpedidoDevolucaoInclude = {
  pedido: {
    select: {
      usuarioId: true,
    },
  },
  atelie: {
    select: {
      nomeComercial: true,
    },
  },
  itens: {
    select: {
      id: true,
      tituloHistorico: true,
      quantidade: true,
      precoUnitarioHistorico: true,
    },
    orderBy: {
      criadoEm: 'asc' as const,
    },
  },
} satisfies Prisma.SubpedidoInclude;

type SubpedidoDevolucaoRow = Prisma.SubpedidoGetPayload<{
  include: typeof subpedidoDevolucaoInclude;
}>;

function toSubpedidoDevolucaoRecord(row: SubpedidoDevolucaoRow): SubpedidoDevolucaoRecord {
  return {
    id: row.id,
    pedidoId: row.pedidoId,
    compradorId: row.pedido.usuarioId,
    atelieId: row.atelieId,
    atelieNome: row.atelie.nomeComercial,
    valorPecasSubpedido: Number(row.valorPecasSubpedido),
    valorFreteSubpedido: Number(row.valorFreteSubpedido),
    valorTotalSubpedido: Number(row.valorTotalSubpedido),
    statusLogistico: row.statusLogistico,
    dataEntrega: row.dataEntrega,
    devolucaoStatus: row.devolucaoStatus,
    devolucaoSolicitadaEm: row.devolucaoSolicitadaEm,
    codigoPostagemReversa: row.codigoPostagemReversa,
    prazoPostagemReversaEm: row.prazoPostagemReversaEm,
    codigoRastreioReverso: row.codigoRastreioReverso,
    devolucaoRetornoConfirmadoEm: row.devolucaoRetornoConfirmadoEm,
    devolucaoRepasseCongelado: row.devolucaoRepasseCongelado,
    devolucaoRepasseCancelado: row.devolucaoRepasseCancelado,
    valorEstornoDevolucao:
      row.valorEstornoDevolucao !== null ? Number(row.valorEstornoDevolucao) : null,
    referenciaEstornoDevolucao: row.referenciaEstornoDevolucao,
    devolucaoObservacaoComprador: row.devolucaoObservacaoComprador,
    criadoEm: row.criadoEm,
    itens: row.itens.map((item) => ({
      id: item.id,
      tituloHistorico: item.tituloHistorico,
      quantidade: item.quantidade,
      precoUnitarioHistorico: Number(item.precoUnitarioHistorico),
    })),
  };
}

export class PrismaDevolucaoRepository implements DevolucaoRepository {
  async findSubpedidoById(subpedidoId: string): Promise<SubpedidoDevolucaoRecord | null> {
    const row = await prisma.subpedido.findUnique({
      where: { id: subpedidoId },
      include: subpedidoDevolucaoInclude,
    });
    return row ? toSubpedidoDevolucaoRecord(row) : null;
  }

  async listSubpedidosByComprador(
    compradorId: string,
  ): Promise<readonly SubpedidoDevolucaoRecord[]> {
    const rows = await prisma.subpedido.findMany({
      where: {
        pedido: {
          usuarioId: compradorId,
        },
      },
      include: subpedidoDevolucaoInclude,
      orderBy: {
        criadoEm: 'desc',
      },
    });
    return rows.map(toSubpedidoDevolucaoRecord);
  }

  async findPapelUsuario(usuarioId: string): Promise<PapelUsuario | null> {
    const papeis = await prisma.usuarioPapel.findMany({
      where: { usuarioId },
      select: { papel: true },
    });
    if (papeis.some((item) => item.papel === 'ADMIN')) {
      return 'ADMIN';
    }
    return papeis[0]?.papel ?? null;
  }

  async registrarSolicitacaoDevolucao(
    input: RegistrarSolicitacaoDevolucaoInput,
  ): Promise<SubpedidoDevolucaoRecord> {
    const updated = await prisma.subpedido.update({
      where: { id: input.subpedidoId },
      data: {
        statusLogistico: 'DEVOLUCAO_SOLICITADA',
        devolucaoStatus: 'SOLICITADA_AGUARDANDO_POSTAGEM',
        devolucaoSolicitadaEm: input.solicitadaEm,
        codigoPostagemReversa: input.codigoPostagemReversa,
        prazoPostagemReversaEm: input.prazoPostagemReversaEm,
        devolucaoRepasseCongelado: true,
        devolucaoObservacaoComprador: input.observacaoComprador,
      },
      include: subpedidoDevolucaoInclude,
    });
    return toSubpedidoDevolucaoRecord(updated);
  }

  async registrarRetornoEEstorno(
    input: RegistrarRetornoEstornoDevolucaoInput,
  ): Promise<SubpedidoDevolucaoRecord> {
    const updated = await prisma.subpedido.update({
      where: { id: input.subpedidoId },
      data: {
        devolucaoStatus: 'CONCLUIDA_ESTORNADA',
        codigoRastreioReverso: input.codigoRastreioReverso,
        devolucaoRetornoConfirmadoEm: input.retornoConfirmadoEm,
        devolucaoRepasseCongelado: true,
        devolucaoRepasseCancelado: true,
        valorEstornoDevolucao: input.valorEstornoDevolucao,
        referenciaEstornoDevolucao: input.referenciaEstornoDevolucao,
      },
      include: subpedidoDevolucaoInclude,
    });
    return toSubpedidoDevolucaoRecord(updated);
  }
}

export const prismaDevolucaoRepository = new PrismaDevolucaoRepository();
