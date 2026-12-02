import { prisma } from '../config/database.js';
import type {
  CriarRepasseCustodiaRepoInput,
  RepassePixPersistido,
  RepassePixRepository,
  StatusRepassePixDominio,
  SubpedidoParaRepasse,
} from './contracts/repassesPix.contracts.js';

interface RepassePrismaRow {
  id: string;
  subpedidoId: string;
  atelieId: string;
  artesaoId: string;
  valorBrutoPecas: { toNumber(): number };
  taxaComissaoPercentual: { toNumber(): number };
  valorComissaoPlataforma: { toNumber(): number };
  valorLiquidoArtesao: { toNumber(): number };
  tipoChavePixSnapshot: string;
  chavePixCriptografadaSnapshot: string;
  status: string;
  dataEntregaConfirmada: Date | null;
  dataPrevisaoLiberacao: Date | null;
  idempotencyKey: string;
  codigoEndToEndBacen: string | null;
  liquidadoEm: Date | null;
  motivoCongelamento: string | null;
  congeladoEm: Date | null;
  criadoEm: Date;
  subpedido: {
    statusLogistico: string;
    pedido: { codigoPedido: string };
  };
}

function mapRepasse(row: RepassePrismaRow): RepassePixPersistido {
  return {
    id: row.id,
    subpedidoId: row.subpedidoId,
    codigoPedido: row.subpedido.pedido.codigoPedido,
    atelieId: row.atelieId,
    artesaoId: row.artesaoId,
    valorBrutoPecas: row.valorBrutoPecas.toNumber(),
    taxaComissaoPercentual: row.taxaComissaoPercentual.toNumber(),
    valorComissaoPlataforma: row.valorComissaoPlataforma.toNumber(),
    valorLiquidoArtesao: row.valorLiquidoArtesao.toNumber(),
    tipoChavePixSnapshot: row.tipoChavePixSnapshot,
    chavePixCriptografadaSnapshot: row.chavePixCriptografadaSnapshot,
    status: row.status as StatusRepassePixDominio,
    statusLogisticoSubpedido: row.subpedido.statusLogistico,
    dataEntregaConfirmada: row.dataEntregaConfirmada,
    dataPrevisaoLiberacao: row.dataPrevisaoLiberacao,
    idempotencyKey: row.idempotencyKey,
    codigoEndToEndBacen: row.codigoEndToEndBacen,
    liquidadoEm: row.liquidadoEm,
    motivoCongelamento: row.motivoCongelamento,
    congeladoEm: row.congeladoEm,
    criadoEm: row.criadoEm,
  };
}

const REPASSE_INCLUDE = {
  subpedido: {
    select: {
      statusLogistico: true,
      pedido: { select: { codigoPedido: true } },
    },
  },
} as const;

export const prismaRepassePixRepository: RepassePixRepository = {
  async buscarSubpedidoComArtesao(subpedidoId: string): Promise<SubpedidoParaRepasse | null> {
    const row = await prisma.subpedido.findUnique({
      where: { id: subpedidoId },
      select: {
        id: true,
        pedidoId: true,
        atelieId: true,
        valorPecasSubpedido: true,
        statusLogistico: true,
        dataEntrega: true,
        pedido: { select: { codigoPedido: true } },
        itens: { select: { comissaoPlataformaHistorica: true } },
        atelie: {
          select: {
            artesao: {
              select: {
                id: true,
                tipoChavePix: true,
                chavePixCriptografada: true,
              },
            },
          },
        },
      },
    });

    if (!row) return null;

    const comissaoTotalItens = row.itens.reduce(
      (acc, item) => acc + item.comissaoPlataformaHistorica.toNumber(),
      0,
    );

    return {
      id: row.id,
      pedidoId: row.pedidoId,
      codigoPedido: row.pedido.codigoPedido,
      atelieId: row.atelieId,
      artesaoId: row.atelie.artesao.id,
      valorPecasSubpedido: row.valorPecasSubpedido.toNumber(),
      comissaoTotalItens,
      statusLogistico: row.statusLogistico,
      dataEntrega: row.dataEntrega,
      tipoChavePixArtesao: row.atelie.artesao.tipoChavePix,
      chavePixCriptografadaArtesao: row.atelie.artesao.chavePixCriptografada,
    };
  },

  async buscarRepassePorSubpedido(subpedidoId: string): Promise<RepassePixPersistido | null> {
    const row = await prisma.repassePix.findUnique({
      where: { subpedidoId },
      include: REPASSE_INCLUDE,
    });
    return row ? mapRepasse(row as unknown as RepassePrismaRow) : null;
  },

  async criarRepasseEmCustodia(
    input: CriarRepasseCustodiaRepoInput,
  ): Promise<RepassePixPersistido> {
    const row = await prisma.repassePix.create({
      data: {
        subpedidoId: input.subpedidoId,
        atelieId: input.atelieId,
        artesaoId: input.artesaoId,
        valorBrutoPecas: input.valorBrutoPecas,
        taxaComissaoPercentual: input.taxaComissaoPercentual,
        valorComissaoPlataforma: input.valorComissaoPlataforma,
        valorLiquidoArtesao: input.valorLiquidoArtesao,
        tipoChavePixSnapshot: input.tipoChavePixSnapshot,
        chavePixCriptografadaSnapshot: input.chavePixCriptografadaSnapshot,
        status: 'RETIDO_EM_CUSTODIA',
        idempotencyKey: input.idempotencyKey,
      },
      include: REPASSE_INCLUDE,
    });
    return mapRepasse(row as unknown as RepassePrismaRow);
  },

  async registrarEntregaEPrevisaoD7(
    subpedidoId: string,
    dataEntrega: Date,
    dataPrevisaoLiberacao: Date,
  ): Promise<RepassePixPersistido> {
    const row = await prisma.$transaction(async (tx) => {
      await tx.subpedido.update({
        where: { id: subpedidoId },
        data: {
          statusLogistico: 'ENTREGUE',
          dataEntrega,
        },
      });

      return tx.repassePix.update({
        where: { subpedidoId },
        data: {
          dataEntregaConfirmada: dataEntrega,
          dataPrevisaoLiberacao,
        },
        include: REPASSE_INCLUDE,
      });
    });

    return mapRepasse(row as unknown as RepassePrismaRow);
  },

  async congelarRepassePorDisputa(
    subpedidoId: string,
    motivo: string,
    congeladoEm: Date,
  ): Promise<RepassePixPersistido> {
    const row = await prisma.repassePix.update({
      where: { subpedidoId },
      data: {
        status: 'CONGELADO_POR_DISPUTA',
        motivoCongelamento: motivo,
        congeladoEm,
      },
      include: REPASSE_INCLUDE,
    });
    return mapRepasse(row as unknown as RepassePrismaRow);
  },

  async listarRepassesElegiveisLiquidacao(referencia: Date): Promise<RepassePixPersistido[]> {
    const rows = await prisma.repassePix.findMany({
      where: {
        status: 'RETIDO_EM_CUSTODIA',
        dataPrevisaoLiberacao: { lte: referencia },
        subpedido: {
          statusLogistico: 'ENTREGUE',
        },
      },
      orderBy: { dataPrevisaoLiberacao: 'asc' },
      include: REPASSE_INCLUDE,
    });

    return rows.map((r) => mapRepasse(r as unknown as RepassePrismaRow));
  },

  async marcarLiquidadoPix(
    repasseId: string,
    codigoEndToEndBacen: string,
    liquidadoEm: Date,
  ): Promise<RepassePixPersistido> {
    const row = await prisma.repassePix.update({
      where: { id: repasseId },
      data: {
        status: 'LIQUIDADO_PIX',
        codigoEndToEndBacen,
        liquidadoEm,
      },
      include: REPASSE_INCLUDE,
    });
    return mapRepasse(row as unknown as RepassePrismaRow);
  },

  async listarRepassesDoAtelie(atelieId: string): Promise<RepassePixPersistido[]> {
    const rows = await prisma.repassePix.findMany({
      where: { atelieId },
      orderBy: { criadoEm: 'desc' },
      include: REPASSE_INCLUDE,
    });
    return rows.map((r) => mapRepasse(r as unknown as RepassePrismaRow));
  },

  async usuarioEhAdministrador(usuarioId: string): Promise<boolean> {
    const papel = await prisma.usuarioPapel.findFirst({
      where: { usuarioId, papel: 'ADMIN' },
      select: { id: true },
    });
    return Boolean(papel);
  },
};
