import type { Prisma } from '../generated/prisma/client.js';
import type { CotacaoFretePorOrigem } from '../repositories/contracts/frete.contracts.js';
import type { ItemPedidoSnapshot } from '../repositories/contracts/pedidosPagamentos.contracts.js';
import { calcularDataLimiteDiasUteis } from '../utils/diasUteis.util.js';
import {
  centavosParaDecimalString,
  decimalParaCentavos,
  somarCentavos,
} from '../utils/dinheiro.util.js';

export interface ItemSubpedidoPlanejado {
  readonly pecaId: string;
  readonly tituloHistorico: string;
  readonly quantidade: number;
  readonly isFragilHistorico: boolean;
  readonly precoUnitarioCentavos: number;
  readonly precoUnitarioHistoricoDecimal: string;
  readonly comissaoPlataformaCentavos: number;
  readonly comissaoPlataformaHistoricaDecimal: string;
}

export interface SubpedidoPlanejado {
  readonly atelieId: string;
  readonly valorPecasCentavos: number;
  readonly valorFreteCentavos: number;
  readonly valorTotalCentavos: number;
  readonly valorPecasDecimal: string;
  readonly valorFreteDecimal: string;
  readonly valorTotalDecimal: string;
  readonly contemPecaFragil: boolean;
  readonly dataLimitePostagem: Date;
  readonly itens: readonly ItemSubpedidoPlanejado[];
}

export interface ConstruirSubpedidosInput {
  readonly itensSnapshot: readonly ItemPedidoSnapshot[];
  readonly fretesPorOrigem: readonly CotacaoFretePorOrigem[];
  readonly aprovadoEm: Date;
  readonly taxaComissaoPlataforma?: number;
}

const SLA_DIAS_UTEIS_POSTAGEM = 7;

export function resolverTaxaComissaoPlataforma(override?: number): number {
  if (typeof override === 'number' && Number.isFinite(override) && override >= 0 && override <= 0.5) {
    return override;
  }
  const fromEnv = Number(process.env.PLATFORM_COMMISSION_RATE);
  if (Number.isFinite(fromEnv) && fromEnv >= 0 && fromEnv <= 0.5) {
    return fromEnv;
  }
  return 0.1;
}

/**
 * Calcula a comissão da plataforma em centavos inteiros para um item do subpedido,
 * preservando precisão decimal exata (`DECIMAL(10, 2)`).
 */
export function calcularComissaoPlataformaCentavos(
  precoUnitarioCentavos: number,
  quantidade: number,
  taxaComissao: number,
): number {
  const subtotalCentavos = precoUnitarioCentavos * quantidade;
  return Math.round(subtotalCentavos * taxaComissao);
}

/**
 * Função pura e determinística que agrupa o snapshot de um pedido consolidado por ateliê
 * e produz exatamente 1 subpedido independente por ateliê distinto (HU-12 / TC05 / TC11).
 */
export function construirSubpedidosParaPedido(
  input: ConstruirSubpedidosInput,
): readonly SubpedidoPlanejado[] {
  const taxaComissao = resolverTaxaComissaoPlataforma(input.taxaComissaoPlataforma);
  const dataLimitePostagem = calcularDataLimiteDiasUteis(input.aprovadoEm, SLA_DIAS_UTEIS_POSTAGEM);

  const mapaFreteCentavos = new Map<string, number>();
  for (const frete of input.fretesPorOrigem) {
    mapaFreteCentavos.set(frete.atelieId, decimalParaCentavos(frete.valorBrl));
  }

  const grupos = new Map<string, ItemPedidoSnapshot[]>();
  for (const item of input.itensSnapshot) {
    const lista = grupos.get(item.atelieId) ?? [];
    lista.push(item);
    grupos.set(item.atelieId, lista);
  }

  const subpedidos: SubpedidoPlanejado[] = [];
  for (const [atelieId, itensAtelie] of grupos.entries()) {
    const itensPlanejados: ItemSubpedidoPlanejado[] = itensAtelie.map((item) => {
      const precoUnitarioCentavos = decimalParaCentavos(item.precoUnitario);
      const comissaoCentavos = calcularComissaoPlataformaCentavos(
        precoUnitarioCentavos,
        item.quantidade,
        taxaComissao,
      );
      return {
        pecaId: item.pecaId,
        tituloHistorico: item.titulo,
        quantidade: item.quantidade,
        isFragilHistorico: Boolean(item.isFragil),
        precoUnitarioCentavos,
        precoUnitarioHistoricoDecimal: centavosParaDecimalString(precoUnitarioCentavos),
        comissaoPlataformaCentavos: comissaoCentavos,
        comissaoPlataformaHistoricaDecimal: centavosParaDecimalString(comissaoCentavos),
      };
    });

    const valorPecasCentavos = somarCentavos(
      itensPlanejados.map((i) => i.precoUnitarioCentavos * i.quantidade),
    );
    const valorFreteCentavos = mapaFreteCentavos.get(atelieId) ?? 0;
    const valorTotalCentavos = valorPecasCentavos + valorFreteCentavos;

    subpedidos.push({
      atelieId,
      valorPecasCentavos,
      valorFreteCentavos,
      valorTotalCentavos,
      valorPecasDecimal: centavosParaDecimalString(valorPecasCentavos),
      valorFreteDecimal: centavosParaDecimalString(valorFreteCentavos),
      valorTotalDecimal: centavosParaDecimalString(valorTotalCentavos),
      contemPecaFragil: itensPlanejados.some((i) => i.isFragilHistorico),
      dataLimitePostagem,
      itens: itensPlanejados,
    });
  }

  return subpedidos;
}

/**
 * Executa o desmembramento atômico e idempotente do pedido aprovado em subpedidos por ateliê
 * dentro da mesma transação ACID da aprovação financeira (HU-10 + HU-12 / TC05).
 */
export async function desmembrarPedidoAprovadoNaTransacao(params: {
  readonly tx: Prisma.TransactionClient;
  readonly pedidoId: string;
  readonly itensSnapshot: readonly ItemPedidoSnapshot[];
  readonly fretesPorOrigem: readonly CotacaoFretePorOrigem[];
  readonly aprovadoEm: Date;
  readonly taxaComissaoPlataforma?: number;
}): Promise<{ readonly quantidadeSubpedidos: number; readonly recemCriados: boolean }> {
  const existentes = await params.tx.subpedido.count({
    where: { pedidoId: params.pedidoId },
  });

  if (existentes > 0) {
    return { quantidadeSubpedidos: existentes, recemCriados: false };
  }

  const planejados = construirSubpedidosParaPedido({
    itensSnapshot: params.itensSnapshot,
    fretesPorOrigem: params.fretesPorOrigem,
    aprovadoEm: params.aprovadoEm,
    taxaComissaoPlataforma: params.taxaComissaoPlataforma,
  });

  for (const sub of planejados) {
    await params.tx.subpedido.create({
      data: {
        pedidoId: params.pedidoId,
        atelieId: sub.atelieId,
        valorPecasSubpedido: sub.valorPecasDecimal,
        valorFreteSubpedido: sub.valorFreteDecimal,
        valorTotalSubpedido: sub.valorTotalDecimal,
        contemPecaFragil: sub.contemPecaFragil,
        guiaFragilAceito: false,
        statusLogistico: 'AGUARDANDO_POSTAGEM',
        dataLimitePostagem: sub.dataLimitePostagem,
        itens: {
          create: sub.itens.map((item) => ({
            pecaId: item.pecaId,
            tituloHistorico: item.tituloHistorico,
            quantidade: item.quantidade,
            isFragilHistorico: item.isFragilHistorico,
            precoUnitarioHistorico: item.precoUnitarioHistoricoDecimal,
            comissaoPlataformaHistorica: item.comissaoPlataformaHistoricaDecimal,
          })),
        },
      },
    });
  }

  await params.tx.pedido.update({
    where: { id: params.pedidoId },
    data: {
      subpedidosGerados: true,
      subpedidosGeradosEm: params.aprovadoEm,
      atualizadoEm: params.aprovadoEm,
    },
  });

  return { quantidadeSubpedidos: planejados.length, recemCriados: true };
}
