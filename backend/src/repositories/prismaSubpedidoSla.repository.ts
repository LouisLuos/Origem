import { prisma } from '../config/database.js';
import { env } from '../config/env.js';
import type {
  SubpedidoPendentePostagemSla,
  SubpedidoSlaRepository,
} from './contracts/slaPostagem.contracts.js';

export interface SubpedidoSlaDbRecord {
  readonly id: string;
  readonly pedidoId: string;
  readonly atelieId: string;
  readonly codigoRastreio: string | null;
  readonly dataPostagem: Date | null;
  readonly criadoEm: Date;
  readonly pedido: {
    readonly codigoPedido: string;
    readonly pagoEm: Date | null;
    readonly criadoEm: Date;
  };
  readonly atelie: {
    readonly nomeComercial: string;
    readonly artesao: {
      readonly usuario: {
        readonly id: string;
        readonly nome: string;
        readonly email: string;
        readonly telefoneWhatsapp: string | null;
      };
    };
  };
  readonly itens: readonly {
    readonly tituloHistorico: string;
    readonly quantidade: number;
  }[];
}

export interface PrismaSubpedidoSlaDeps {
  readonly databaseConfigured?: boolean;
  readonly findPendingSubpedidos?: () => Promise<SubpedidoSlaDbRecord[]>;
}

/**
 * Repositório real de fiscalização do SLA de postagem (HU-12/HU-13/HU-17) sobre a tabela `subpedidos`.
 * Mantém o stub `unconfiguredSubpedidoSlaRepository` disponível em `slaPostagem.contracts.ts` para testes isolados.
 */
export function createPrismaSubpedidoSlaRepository(
  deps: PrismaSubpedidoSlaDeps = {},
): SubpedidoSlaRepository {
  const configured = deps.databaseConfigured ?? Boolean(env.DATABASE_URL?.trim());
  const findPending =
    deps.findPendingSubpedidos ??
    (() =>
      prisma.subpedido.findMany({
        where: {
          statusLogistico: 'AGUARDANDO_POSTAGEM',
          codigoRastreio: null,
          dataPostagem: null,
        },
        select: {
          id: true,
          pedidoId: true,
          atelieId: true,
          codigoRastreio: true,
          dataPostagem: true,
          criadoEm: true,
          pedido: {
            select: {
              codigoPedido: true,
              pagoEm: true,
              criadoEm: true,
            },
          },
          atelie: {
            select: {
              nomeComercial: true,
              artesao: {
                select: {
                  usuario: {
                    select: {
                      id: true,
                      nome: true,
                      email: true,
                      telefoneWhatsapp: true,
                    },
                  },
                },
              },
            },
          },
          itens: {
            select: {
              tituloHistorico: true,
              quantidade: true,
            },
          },
        },
        orderBy: { criadoEm: 'asc' },
      }));

  return {
    configurado: configured,

    async listarAguardandoPostagem(): Promise<SubpedidoPendentePostagemSla[]> {
      if (!configured) {
        return [];
      }

      const registros = await findPending();
      return registros.map((sub) => {
        const titular = sub.atelie.artesao.usuario;
        const resumoItens = sub.itens.map((item) =>
          item.quantidade > 1
            ? `${item.quantidade}x ${item.tituloHistorico}`
            : item.tituloHistorico,
        );

        return {
          subpedidoId: sub.id,
          pedidoId: sub.pedidoId,
          codigoPedido: sub.pedido.codigoPedido,
          atelieId: sub.atelieId,
          atelieNome: sub.atelie.nomeComercial,
          titularUsuarioId: titular.id,
          titularNome: titular.nome,
          titularEmail: titular.email,
          titularWhatsapp: titular.telefoneWhatsapp ?? null,
          consentimentoWhatsappTitular: Boolean(titular.telefoneWhatsapp),
          statusLogistico: 'AGUARDANDO_POSTAGEM',
          codigoRastreio: sub.codigoRastreio,
          dataPostagem: sub.dataPostagem,
          pagamentoAprovadoEm: sub.pedido.pagoEm ?? sub.pedido.criadoEm ?? sub.criadoEm,
          resumoItens,
        };
      });
    },
  };
}

export const prismaSubpedidoSlaRepository: SubpedidoSlaRepository =
  createPrismaSubpedidoSlaRepository();
