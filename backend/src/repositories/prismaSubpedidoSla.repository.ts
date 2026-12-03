import { prisma } from '../config/database.js';
import type {
  SubpedidoPendentePostagemSla,
  SubpedidoSlaRepository,
} from './contracts/slaPostagem.contracts.js';

/**
 * Implementação real em Prisma/PostgreSQL do repositório de fiscalização de SLA de postagem (HU-13 + HU-17).
 * Substitui `unconfiguredSubpedidoSlaRepository` no `worker.ts` consultando os subpedidos
 * em estado `AGUARDANDO_POSTAGEM` sem código de rastreio nem data de postagem.
 */
export const prismaSubpedidoSlaRepository: SubpedidoSlaRepository = {
  configurado: true,

  async listarAguardandoPostagem(): Promise<SubpedidoPendentePostagemSla[]> {
    const subpedidos = await prisma.subpedido.findMany({
      where: {
        statusLogistico: 'AGUARDANDO_POSTAGEM',
        codigoRastreio: null,
        dataPostagem: null,
      },
      include: {
        pedido: {
          select: {
            id: true,
            codigoPedido: true,
            pagoEm: true,
            criadoEm: true,
          },
        },
        atelie: {
          select: {
            id: true,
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
      orderBy: { dataLimitePostagem: 'asc' },
      take: 200,
    });

    return subpedidos.map((sub) => {
      const titular = sub.atelie.artesao.usuario;
      return {
        subpedidoId: sub.id,
        pedidoId: sub.pedido.id,
        codigoPedido: sub.pedido.codigoPedido,
        atelieId: sub.atelie.id,
        atelieNome: sub.atelie.nomeComercial,
        titularUsuarioId: titular.id,
        titularNome: titular.nome,
        titularEmail: titular.email,
        titularWhatsapp: titular.telefoneWhatsapp ?? null,
        consentimentoWhatsappTitular: Boolean(titular.telefoneWhatsapp),
        statusLogistico: 'AGUARDANDO_POSTAGEM',
        codigoRastreio: sub.codigoRastreio,
        dataPostagem: sub.dataPostagem,
        pagamentoAprovadoEm: sub.pedido.pagoEm ?? sub.pedido.criadoEm,
        resumoItens: sub.itens.map((item) => `${item.quantidade}x ${item.tituloHistorico}`),
      };
    });
  },
};
