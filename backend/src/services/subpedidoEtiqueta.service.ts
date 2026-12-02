import crypto from 'node:crypto';
import {
  GUIA_EMBALAGEM_FRAGIL_PASSOS,
  SUBPEDIDO_ERROR_CODES,
  type EtiquetaEnvioEmitida,
  type SubpedidoDetalhado,
  type SubpedidoRepository,
} from '../repositories/contracts/subpedidos.contracts.js';
import { prismaSubpedidoRepository } from '../repositories/prismaSubpedido.repository.js';
import { AppError } from '../utils/AppError.js';
import { centavosParaDecimalString, decimalParaCentavos } from '../utils/dinheiro.util.js';

export interface SubpedidoEtiquetaService {
  listarPorAtelie(atelieId: string): Promise<readonly SubpedidoDetalhado[]>;
  aceitarGuiaEmbalagemFragil(params: {
    readonly atelieId: string;
    readonly subpedidoId: string;
    readonly usuarioId: string;
  }): Promise<{ readonly subpedido: SubpedidoDetalhado; readonly guiaPassos: readonly string[] }>;
  emitirEtiqueta(params: {
    readonly atelieId: string;
    readonly subpedidoId: string;
  }): Promise<EtiquetaEnvioEmitida>;
}

export interface SubpedidoEtiquetaServiceDeps {
  readonly repository?: SubpedidoRepository;
  readonly now?: () => Date;
}

function gerarCodigoEtiqueta(codigoPedido: string, subpedidoId: string): string {
  const sufixo = crypto
    .createHash('sha256')
    .update(`${codigoPedido}:${subpedidoId}`)
    .digest('hex')
    .slice(0, 8)
    .toUpperCase();
  return `ETQ-${codigoPedido.replace(/[^A-Z0-9]/gi, '').slice(-8).toUpperCase()}-${sufixo}`;
}

export function createSubpedidoEtiquetaService(
  deps?: SubpedidoEtiquetaServiceDeps,
): SubpedidoEtiquetaService {
  const repository = deps?.repository ?? prismaSubpedidoRepository;
  const now = deps?.now ?? (() => new Date());

  return {
    listarPorAtelie(atelieId: string): Promise<readonly SubpedidoDetalhado[]> {
      return repository.listarPorAtelie(atelieId);
    },

    async aceitarGuiaEmbalagemFragil(params) {
      const existente = await repository.buscarPorIdENoAtelie(params.subpedidoId, params.atelieId);
      if (!existente) {
        throw new AppError(
          'Subpedido não encontrado para este ateliê.',
          404,
          SUBPEDIDO_ERROR_CODES.SUBPEDIDO_NAO_ENCONTRADO,
        );
      }

      if (existente.guiaFragilAceito) {
        return { subpedido: existente, guiaPassos: GUIA_EMBALAGEM_FRAGIL_PASSOS };
      }

      const atualizado = await repository.registrarAceiteGuiaFragil({
        subpedidoId: params.subpedidoId,
        atelieId: params.atelieId,
        usuarioId: params.usuarioId,
        aceitoEm: now(),
      });

      if (!atualizado) {
        throw new AppError(
          'Subpedido não encontrado para este ateliê.',
          404,
          SUBPEDIDO_ERROR_CODES.SUBPEDIDO_NAO_ENCONTRADO,
        );
      }

      return { subpedido: atualizado, guiaPassos: GUIA_EMBALAGEM_FRAGIL_PASSOS };
    },

    async emitirEtiqueta(params): Promise<EtiquetaEnvioEmitida> {
      const subpedido = await repository.buscarPorIdENoAtelie(params.subpedidoId, params.atelieId);
      if (!subpedido) {
        throw new AppError(
          'Subpedido não encontrado para este ateliê.',
          404,
          SUBPEDIDO_ERROR_CODES.SUBPEDIDO_NAO_ENCONTRADO,
        );
      }

      if (
        subpedido.statusLogistico === 'CANCELADO_POR_ATRASO' ||
        subpedido.statusLogistico === 'DEVOLUCAO_SOLICITADA'
      ) {
        throw new AppError(
          'Não é possível emitir etiqueta para um subpedido cancelado ou em devolução.',
          409,
          SUBPEDIDO_ERROR_CODES.SUBPEDIDO_STATUS_INVALIDO_ETIQUETA,
        );
      }

      // HU-12 / TC11: trava obrigatória HTTP 428 Precondition Required para peças frágeis sem aceite
      if (subpedido.contemPecaFragil && !subpedido.guiaFragilAceito) {
        throw new AppError(
          'Este subpedido contém peça frágil (cerâmica/barro). Confirme a leitura do Guia de Embalagem Segura antes de emitir a etiqueta de envio.',
          428,
          SUBPEDIDO_ERROR_CODES.GUIA_EMBALAGEM_FRAGIL_NAO_ACEITO,
        );
      }

      let final = subpedido;
      if (!final.etiquetaCodigo || !final.etiquetaEmitidaEm) {
        const valorSeguroCentavos = decimalParaCentavos(subpedido.valorPecasSubpedido);
        const atualizado = await repository.registrarEmissaoEtiqueta({
          subpedidoId: subpedido.id,
          atelieId: subpedido.atelieId,
          etiquetaCodigo: gerarCodigoEtiqueta(subpedido.codigoPedido, subpedido.id),
          valorSeguroDecimal: centavosParaDecimalString(valorSeguroCentavos),
          emitidaEm: now(),
        });

        if (!atualizado) {
          throw new AppError(
            'Subpedido não encontrado para este ateliê.',
            404,
            SUBPEDIDO_ERROR_CODES.SUBPEDIDO_NAO_ENCONTRADO,
          );
        }
        final = atualizado;
      }

      const totalItens = final.itens.reduce((acc, item) => acc + item.quantidade, 0);

      return {
        subpedidoId: final.id,
        pedidoId: final.pedidoId,
        codigoPedido: final.codigoPedido,
        atelieId: final.atelieId,
        etiquetaCodigo: final.etiquetaCodigo as string,
        emitidaEm: final.etiquetaEmitidaEm as string,
        declaracaoValorSeguroBrl: final.etiquetaValorSeguro ?? final.valorPecasSubpedido,
        seguroCargaAtivo: true,
        contemPecaFragil: final.contemPecaFragil,
        guiaFragilAceito: final.guiaFragilAceito,
        destinatario: final.enderecoEntrega,
        totalItens,
      };
    },
  };
}

export const subpedidoEtiquetaService = createSubpedidoEtiquetaService();
