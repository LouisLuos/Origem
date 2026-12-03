import type { Prisma } from '../generated/prisma/client.js';
import type { PapelUsuario } from '../generated/prisma/enums.js';
import { prisma } from '../config/database.js';
import { AppError } from '../utils/AppError.js';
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

async function repasseJaLiquidado(
  tx: Prisma.TransactionClient,
  subpedidoId: string,
): Promise<boolean> {
  const repasse = await tx.repassePix.findUnique({
    where: { subpedidoId },
    select: { status: true },
  });
  return repasse?.status === 'LIQUIDADO_PIX';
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
    const updated = await prisma.$transaction(async (tx) => {
      // UPDATE condicional: trava a linha e só transiciona se o subpedido ainda estiver
      // ENTREGUE e sem devolução. Uma requisição concorrente reavalia o WHERE após o
      // commit da primeira e afeta 0 linhas.
      const reivindicado = await tx.subpedido.updateMany({
        where: {
          id: input.subpedidoId,
          statusLogistico: 'ENTREGUE',
          devolucaoStatus: null,
        },
        data: {
          statusLogistico: 'DEVOLUCAO_SOLICITADA',
          devolucaoStatus: 'SOLICITADA_AGUARDANDO_POSTAGEM',
          devolucaoSolicitadaEm: input.solicitadaEm,
          codigoPostagemReversa: input.codigoPostagemReversa,
          prazoPostagemReversaEm: input.prazoPostagemReversaEm,
          devolucaoObservacaoComprador: input.observacaoComprador,
        },
      });
      if (reivindicado.count === 0) {
        throw new AppError(
          'O subpedido já possui devolução registrada ou mudou de estado durante a solicitação.',
          409,
          'DEVOLUCAO_CONFLITO_CONCORRENTE',
        );
      }

      await tx.repassePix.updateMany({
        where: {
          subpedidoId: input.subpedidoId,
          status: { in: ['RETIDO_EM_CUSTODIA', 'CONGELADO_POR_DISPUTA'] },
        },
        data: {
          status: 'CONGELADO_POR_ARREPENDIMENTO',
          motivoCongelamento: 'DEVOLUCAO_CDC_ARREPENDIMENTO',
          congeladoEm: input.solicitadaEm,
        },
      });

      // Reflete o estado real: um repasse já liquidado via Pix não pode ser congelado.
      const repasseLiquidado = await repasseJaLiquidado(tx, input.subpedidoId);

      return tx.subpedido.update({
        where: { id: input.subpedidoId },
        data: { devolucaoRepasseCongelado: !repasseLiquidado },
        include: subpedidoDevolucaoInclude,
      });
    });
    return toSubpedidoDevolucaoRecord(updated);
  }

  async registrarRetornoEEstorno(
    input: RegistrarRetornoEstornoDevolucaoInput,
  ): Promise<SubpedidoDevolucaoRecord> {
    const updated = await prisma.$transaction(async (tx) => {
      // UPDATE condicional: impede que duas confirmações concorrentes concluam o estorno.
      const reivindicado = await tx.subpedido.updateMany({
        where: {
          id: input.subpedidoId,
          devolucaoStatus: { in: ['SOLICITADA_AGUARDANDO_POSTAGEM', 'EM_TRANSITO_REVERSO'] },
        },
        data: {
          devolucaoStatus: 'CONCLUIDA_ESTORNADA',
          statusRepasse: 'ESTORNADO',
          codigoRastreioReverso: input.codigoRastreioReverso,
          devolucaoRetornoConfirmadoEm: input.retornoConfirmadoEm,
          valorEstornoDevolucao: input.valorEstornoDevolucao,
          referenciaEstornoDevolucao: input.referenciaEstornoDevolucao,
        },
      });
      if (reivindicado.count === 0) {
        throw new AppError(
          'O estorno integral desta devolução já foi processado ou não há devolução ativa.',
          409,
          'DEVOLUCAO_JA_ESTORNADA',
        );
      }

      await tx.repassePix.updateMany({
        where: {
          subpedidoId: input.subpedidoId,
          status: { in: ['CONGELADO_POR_ARREPENDIMENTO', 'CONGELADO_POR_DISPUTA', 'RETIDO_EM_CUSTODIA'] },
        },
        data: {
          status: 'CANCELADO',
          motivoCongelamento: 'DEVOLUCAO_CDC_ESTORNO_INTEGRAL',
        },
      });

      const repasseLiquidado = await repasseJaLiquidado(tx, input.subpedidoId);

      return tx.subpedido.update({
        where: { id: input.subpedidoId },
        data: {
          devolucaoRepasseCongelado: !repasseLiquidado,
          devolucaoRepasseCancelado: !repasseLiquidado,
        },
        include: subpedidoDevolucaoInclude,
      });
    });
    return toSubpedidoDevolucaoRecord(updated);
  }
}

export const prismaDevolucaoRepository = new PrismaDevolucaoRepository();
