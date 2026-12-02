import { prisma } from '../config/database.js';
import type {
  ArbitrarDisputaRepoInput,
  CriarDisputaRepoInput,
  DisputaPersistida,
  DisputaRepository,
  FotoEvidenciaDisputa,
  StatusDisputaDominio,
  StatusRepasseDominio,
  SubpedidoParaDisputa,
} from './contracts/disputas.contracts.js';

function normalizarFotos(raw: unknown): readonly FotoEvidenciaDisputa[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      tipo: String(item.tipo) as FotoEvidenciaDisputa['tipo'],
      url: String(item.url ?? ''),
      ...(typeof item.descricao === 'string' && item.descricao.trim() ? { descricao: item.descricao } : {}),
    }));
}

interface DisputaPrismaRow {
  id: string;
  subpedidoId: string;
  compradorId: string;
  motivo: string;
  descricao: string;
  fotosEvidencia: unknown;
  status: string;
  prazoLimiteHoras: number;
  abertaEm: Date;
  laudoAdministrativo: string | null;
  embalagemAdequada: boolean | null;
  danoTransportadora: boolean | null;
  arbitradaPorUsuarioId: string | null;
  arbitradaEm: Date | null;
  valorReembolsoComprador: { toNumber(): number } | null;
  statusReembolsoGateway: string | null;
  referenciaEstornoGateway: string | null;
  cobertoPorSeguroCarga: boolean;
  comprador: { nome: string };
  subpedido: {
    statusLogistico: string;
    statusRepasse: string;
    valorTotalSubpedido: { toNumber(): number };
    dataEntrega: Date | null;
    pedido: { codigoPedido: string };
    atelie: { nomeComercial: string };
  };
}

function mapDisputa(row: DisputaPrismaRow): DisputaPersistida {
  return {
    id: row.id,
    subpedidoId: row.subpedidoId,
    codigoPedido: row.subpedido.pedido.codigoPedido,
    nomeAtelie: row.subpedido.atelie.nomeComercial,
    valorTotalSubpedido: row.subpedido.valorTotalSubpedido.toNumber(),
    statusLogisticoSubpedido: row.subpedido.statusLogistico,
    statusRepasseSubpedido: row.subpedido.statusRepasse as StatusRepasseDominio,
    compradorId: row.compradorId,
    compradorNome: row.comprador.nome,
    motivo: row.motivo,
    descricao: row.descricao,
    fotosEvidencia: normalizarFotos(row.fotosEvidencia),
    status: row.status as StatusDisputaDominio,
    prazoLimiteHoras: row.prazoLimiteHoras,
    abertaEm: row.abertaEm,
    dataEntregaSubpedido: row.subpedido.dataEntrega,
    laudoAdministrativo: row.laudoAdministrativo,
    embalagemAdequada: row.embalagemAdequada,
    danoTransportadora: row.danoTransportadora,
    arbitradaPorUsuarioId: row.arbitradaPorUsuarioId,
    arbitradaEm: row.arbitradaEm,
    valorReembolsoComprador: row.valorReembolsoComprador
      ? row.valorReembolsoComprador.toNumber()
      : null,
    statusReembolsoGateway: row.statusReembolsoGateway,
    referenciaEstornoGateway: row.referenciaEstornoGateway,
    cobertoPorSeguroCarga: row.cobertoPorSeguroCarga,
  };
}

const DISPUTA_INCLUDE = {
  comprador: { select: { nome: true } },
  subpedido: {
    select: {
      statusLogistico: true,
      statusRepasse: true,
      valorTotalSubpedido: true,
      dataEntrega: true,
      pedido: { select: { codigoPedido: true } },
      atelie: { select: { nomeComercial: true } },
    },
  },
} as const;

export const prismaDisputaRepository: DisputaRepository = {
  async buscarSubpedidoPorId(subpedidoId: string): Promise<SubpedidoParaDisputa | null> {
    const row = await prisma.subpedido.findUnique({
      where: { id: subpedidoId },
      select: {
        id: true,
        pedidoId: true,
        atelieId: true,
        valorPecasSubpedido: true,
        valorFreteSubpedido: true,
        valorTotalSubpedido: true,
        statusLogistico: true,
        statusRepasse: true,
        dataEntrega: true,
        pedido: { select: { codigoPedido: true, usuarioId: true } },
        atelie: { select: { nomeComercial: true } },
        disputa: { select: { id: true } },
      },
    });

    if (!row) return null;

    return {
      id: row.id,
      pedidoId: row.pedidoId,
      codigoPedido: row.pedido.codigoPedido,
      compradorId: row.pedido.usuarioId,
      atelieId: row.atelieId,
      nomeAtelie: row.atelie.nomeComercial,
      valorPecasSubpedido: row.valorPecasSubpedido.toNumber(),
      valorFreteSubpedido: row.valorFreteSubpedido.toNumber(),
      valorTotalSubpedido: row.valorTotalSubpedido.toNumber(),
      statusLogistico: row.statusLogistico,
      statusRepasse: row.statusRepasse as StatusRepasseDominio,
      dataEntrega: row.dataEntrega,
      possuiDisputa: Boolean(row.disputa),
    };
  },

  async listarSubpedidosDoComprador(compradorId: string): Promise<SubpedidoParaDisputa[]> {
    const rows = await prisma.subpedido.findMany({
      where: {
        pedido: { usuarioId: compradorId },
      },
      orderBy: { criadoEm: 'desc' },
      select: {
        id: true,
        pedidoId: true,
        atelieId: true,
        valorPecasSubpedido: true,
        valorFreteSubpedido: true,
        valorTotalSubpedido: true,
        statusLogistico: true,
        statusRepasse: true,
        dataEntrega: true,
        pedido: { select: { codigoPedido: true, usuarioId: true } },
        atelie: { select: { nomeComercial: true } },
        disputa: { select: { id: true } },
      },
    });

    return rows.map((row) => ({
      id: row.id,
      pedidoId: row.pedidoId,
      codigoPedido: row.pedido.codigoPedido,
      compradorId: row.pedido.usuarioId,
      atelieId: row.atelieId,
      nomeAtelie: row.atelie.nomeComercial,
      valorPecasSubpedido: row.valorPecasSubpedido.toNumber(),
      valorFreteSubpedido: row.valorFreteSubpedido.toNumber(),
      valorTotalSubpedido: row.valorTotalSubpedido.toNumber(),
      statusLogistico: row.statusLogistico,
      statusRepasse: row.statusRepasse as StatusRepasseDominio,
      dataEntrega: row.dataEntrega,
      possuiDisputa: Boolean(row.disputa),
    }));
  },

  async criarDisputaECongelarRepasse(input: CriarDisputaRepoInput): Promise<DisputaPersistida> {
    const criada = await prisma.$transaction(async (tx) => {
      await tx.subpedido.update({
        where: { id: input.subpedidoId },
        data: {
          statusLogistico: 'EM_DISPUTA',
          statusRepasse: 'CONGELADO_POR_DISPUTA',
        },
      });

      return tx.disputa.create({
        data: {
          subpedidoId: input.subpedidoId,
          compradorId: input.compradorId,
          motivo: input.motivo,
          descricao: input.descricao,
          fotosEvidencia: input.fotosEvidencia.map((f) => ({
            tipo: f.tipo,
            url: f.url,
            ...(f.descricao ? { descricao: f.descricao } : {}),
          })),
          status: 'ABERTA',
          prazoLimiteHoras: 48,
          abertaEm: input.abertaEm,
        },
        include: DISPUTA_INCLUDE,
      });
    });

    return mapDisputa(criada as unknown as DisputaPrismaRow);
  },

  async buscarDisputaPorId(disputaId: string): Promise<DisputaPersistida | null> {
    const row = await prisma.disputa.findUnique({
      where: { id: disputaId },
      include: DISPUTA_INCLUDE,
    });
    return row ? mapDisputa(row as unknown as DisputaPrismaRow) : null;
  },

  async listarDisputasDoComprador(compradorId: string): Promise<DisputaPersistida[]> {
    const rows = await prisma.disputa.findMany({
      where: { compradorId },
      orderBy: { abertaEm: 'desc' },
      include: DISPUTA_INCLUDE,
    });
    return rows.map((r) => mapDisputa(r as unknown as DisputaPrismaRow));
  },

  async listarTodasDisputas(status?: StatusDisputaDominio): Promise<DisputaPersistida[]> {
    const rows = await prisma.disputa.findMany({
      ...(status ? { where: { status } } : {}),
      orderBy: { abertaEm: 'desc' },
      include: DISPUTA_INCLUDE,
    });
    return rows.map((r) => mapDisputa(r as unknown as DisputaPrismaRow));
  },

  async concluirArbitragem(input: ArbitrarDisputaRepoInput): Promise<DisputaPersistida> {
    const atualizada = await prisma.$transaction(async (tx) => {
      await tx.subpedido.update({
        where: { id: input.subpedidoId },
        data: {
          statusRepasse: input.statusRepasseSubpedido,
          statusLogistico: input.statusLogisticoSubpedido,
        },
      });

      return tx.disputa.update({
        where: { id: input.disputaId },
        data: {
          status: input.statusDisputa,
          laudoAdministrativo: input.laudoAdministrativo,
          embalagemAdequada: input.embalagemAdequada,
          danoTransportadora: input.danoTransportadora,
          arbitradaPorUsuarioId: input.administradorId,
          arbitradaEm: input.arbitradaEm,
          valorReembolsoComprador: input.valorReembolsoComprador,
          statusReembolsoGateway: input.statusReembolsoGateway,
          referenciaEstornoGateway: input.referenciaEstornoGateway,
          cobertoPorSeguroCarga: input.cobertoPorSeguroCarga,
        },
        include: DISPUTA_INCLUDE,
      });
    });

    return mapDisputa(atualizada as unknown as DisputaPrismaRow);
  },

  async usuarioEhAdministrador(usuarioId: string): Promise<boolean> {
    const papel = await prisma.usuarioPapel.findFirst({
      where: {
        usuarioId,
        papel: 'ADMIN',
      },
      select: { id: true },
    });
    return Boolean(papel);
  },
};
