import crypto from 'node:crypto';
import {
  JANELA_CUSTODIA_D7_MS,
  REPASSE_ERROR_CODES,
  TAXA_COMISSAO_PADRAO_PERCENTUAL,
  type PixTransferenciaInput,
  type PixTransferenciaProvider,
  type PixTransferenciaResultado,
  type RepassePixPersistido,
  type RepassePixRepository,
} from '../repositories/contracts/repassesPix.contracts.js';
import { prismaRepassePixRepository } from '../repositories/prismaRepassePix.repository.js';
import { AppError } from '../utils/AppError.js';
import {
  validarConfirmacaoEntrega,
  validarCongelamentoDisputa,
} from '../validators/repassePix.validator.js';

function arredondarMoeda(valor: number): number {
  return Math.round(valor * 100) / 100;
}

/**
 * Gera código End-to-End no formato padrão do BACEN (32 caracteres):
 * `E` + ISPB (8 dígitos) + `YYYYMMDDHHmm` (12 dígitos) + identificador único (11 caracteres).
 */
export function gerarCodigoEndToEndBacen(referencia: Date, semente?: string): string {
  const ispbOrigem = '18236120';
  const yyyy = String(referencia.getUTCFullYear());
  const mm = String(referencia.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(referencia.getUTCDate()).padStart(2, '0');
  const hh = String(referencia.getUTCHours()).padStart(2, '0');
  const mi = String(referencia.getUTCMinutes()).padStart(2, '0');
  const sufixo = (
    semente
      ? crypto.createHash('sha256').update(semente).digest('hex')
      : crypto.randomBytes(8).toString('hex')
  )
    .toUpperCase()
    .slice(0, 11);

  return `E${ispbOrigem}${yyyy}${mm}${dd}${hh}${mi}${sufixo}`;
}

export const defaultPixTransferenciaProvider: PixTransferenciaProvider = {
  async transferir(input: PixTransferenciaInput): Promise<PixTransferenciaResultado> {
    const agora = new Date();
    return {
      codigoEndToEndBacen: gerarCodigoEndToEndBacen(agora, input.idempotencyKey),
      liquidadoEm: agora,
    };
  },
};

export interface ExtratoRepassesAtelie {
  readonly resumo: {
    readonly totalRetidoCustodia: number;
    readonly totalCongeladoDisputa: number;
    readonly totalLiquidadoPix: number;
    readonly totalComissaoPlataforma: number;
    readonly quantidadeRepasses: number;
  };
  readonly itens: readonly Omit<RepassePixPersistido, 'chavePixCriptografadaSnapshot'>[];
}

export interface ResultadoJobLiquidacaoPix {
  readonly executadaEm: string;
  readonly avaliados: number;
  readonly liquidados: number;
  readonly falhas: number;
  readonly repassesLiquidados: readonly {
    readonly repasseId: string;
    readonly subpedidoId: string;
    readonly valorLiquidoArtesao: number;
    readonly idempotencyKey: string;
    readonly codigoEndToEndBacen: string;
  }[];
}

export interface RepassePixServiceDeps {
  readonly repository?: RepassePixRepository;
  readonly pixProvider?: PixTransferenciaProvider;
  readonly now?: () => Date;
}

export interface RepassePixService {
  criarCustodiaParaSubpedido(subpedidoId: string): Promise<RepassePixPersistido>;
  confirmarEntregaEIniciarJanelaD7(
    subpedidoId: string,
    payload?: unknown,
  ): Promise<RepassePixPersistido>;
  congelarPorDisputa(subpedidoId: string, payload: unknown): Promise<RepassePixPersistido>;
  executarRotinaDiariaLiquidacao(
    administradorId?: string,
  ): Promise<ResultadoJobLiquidacaoPix>;
  listarExtratoAtelie(atelieId: string): Promise<ExtratoRepassesAtelie>;
}

/**
 * Calcula data_previsao_liberacao = data_entrega + 7 dias corridos (Cenário 2 BDD).
 */
export function calcularPrevisaoLiberacaoD7(dataEntrega: Date): Date {
  return new Date(dataEntrega.getTime() + JANELA_CUSTODIA_D7_MS);
}

export function createRepassePixService(deps?: RepassePixServiceDeps): RepassePixService {
  const repository = deps?.repository ?? prismaRepassePixRepository;
  const pixProvider = deps?.pixProvider ?? defaultPixTransferenciaProvider;
  const now = deps?.now ?? (() => new Date());

  return {
    async criarCustodiaParaSubpedido(subpedidoId: string): Promise<RepassePixPersistido> {
      const existente = await repository.buscarRepassePorSubpedido(subpedidoId);
      if (existente) {
        return existente;
      }

      const subpedido = await repository.buscarSubpedidoComArtesao(subpedidoId);
      if (!subpedido) {
        throw new AppError(
          'Subpedido não encontrado para geração de custódia Pix.',
          404,
          REPASSE_ERROR_CODES.SUBPEDIDO_NAO_ENCONTRADO,
        );
      }

      if (!subpedido.tipoChavePixArtesao || !subpedido.chavePixCriptografadaArtesao) {
        throw new AppError(
          'Artesão titular não possui Chave Pix cadastrada para snapshot de repasse.',
          422,
          REPASSE_ERROR_CODES.CHAVE_PIX_ARTESAO_AUSENTE,
        );
      }

      const valorBrutoPecas = arredondarMoeda(subpedido.valorPecasSubpedido);
      const valorComissao =
        subpedido.comissaoTotalItens > 0
          ? arredondarMoeda(subpedido.comissaoTotalItens)
          : arredondarMoeda((valorBrutoPecas * TAXA_COMISSAO_PADRAO_PERCENTUAL) / 100);
      const taxaComissaoPercentual =
        valorBrutoPecas > 0
          ? arredondarMoeda((valorComissao / valorBrutoPecas) * 100)
          : TAXA_COMISSAO_PADRAO_PERCENTUAL;
      const valorLiquidoArtesao = arredondarMoeda(Math.max(0, valorBrutoPecas - valorComissao));

      return repository.criarRepasseEmCustodia({
        subpedidoId: subpedido.id,
        atelieId: subpedido.atelieId,
        artesaoId: subpedido.artesaoId,
        valorBrutoPecas,
        taxaComissaoPercentual,
        valorComissaoPlataforma: valorComissao,
        valorLiquidoArtesao,
        tipoChavePixSnapshot: subpedido.tipoChavePixArtesao,
        chavePixCriptografadaSnapshot: subpedido.chavePixCriptografadaArtesao,
        idempotencyKey: `repasse-pix:${subpedido.id}`,
      });
    },

    async confirmarEntregaEIniciarJanelaD7(
      subpedidoId: string,
      payload?: unknown,
    ): Promise<RepassePixPersistido> {
      const { dataEntrega: dataInformada } = validarConfirmacaoEntrega(payload);
      const repasse = await this.criarCustodiaParaSubpedido(subpedidoId);

      if (repasse.status === 'LIQUIDADO_PIX') {
        throw new AppError(
          'Repasse já liquidado via Pix não pode ter a janela D+7 recalculada.',
          409,
          REPASSE_ERROR_CODES.REPASSE_JA_LIQUIDADO,
        );
      }

      const dataEntrega = dataInformada ?? now();
      const dataPrevisaoLiberacao = calcularPrevisaoLiberacaoD7(dataEntrega);

      return repository.registrarEntregaEPrevisaoD7(
        subpedidoId,
        dataEntrega,
        dataPrevisaoLiberacao,
      );
    },

    async congelarPorDisputa(
      subpedidoId: string,
      payload: unknown,
    ): Promise<RepassePixPersistido> {
      const { motivo } = validarCongelamentoDisputa(payload);
      const repasse = await repository.buscarRepassePorSubpedido(subpedidoId);

      if (!repasse) {
        throw new AppError(
          'Registro de repasse Pix não encontrado para este subpedido.',
          404,
          REPASSE_ERROR_CODES.REPASSE_NAO_ENCONTRADO,
        );
      }

      if (repasse.status === 'LIQUIDADO_PIX') {
        throw new AppError(
          'Não é possível congelar um repasse que já foi liquidado via Pix.',
          409,
          REPASSE_ERROR_CODES.REPASSE_JA_LIQUIDADO,
        );
      }

      if (repasse.status === 'CONGELADO_POR_DISPUTA') {
        return repasse;
      }

      return repository.congelarRepassePorDisputa(subpedidoId, motivo, now());
    },

    async executarRotinaDiariaLiquidacao(
      administradorId?: string,
    ): Promise<ResultadoJobLiquidacaoPix> {
      if (administradorId !== undefined) {
        const ehAdmin = await repository.usuarioEhAdministrador(administradorId);
        if (!ehAdmin) {
          throw new AppError(
            'Apenas administradores podem acionar manualmente a rotina financeira de liquidação Pix.',
            403,
            REPASSE_ERROR_CODES.ACESSO_NEGADO_ADMIN,
          );
        }
      }

      const referencia = now();
      const elegiveis = await repository.listarRepassesElegiveisLiquidacao(referencia);
      const liquidados: Array<{
        readonly repasseId: string;
        readonly subpedidoId: string;
        readonly valorLiquidoArtesao: number;
        readonly idempotencyKey: string;
        readonly codigoEndToEndBacen: string;
      }> = [];
      let falhas = 0;

      for (const repasse of elegiveis) {
        // Segurança dupla: nunca transfere repasse congelado ou fora de custódia
        if (repasse.status !== 'RETIDO_EM_CUSTODIA') {
          continue;
        }
        try {
          const transferencia = await pixProvider.transferir({
            idempotencyKey: repasse.idempotencyKey,
            repasseId: repasse.id,
            valorLiquidoReais: repasse.valorLiquidoArtesao,
            tipoChavePix: repasse.tipoChavePixSnapshot,
            chavePixCriptografada: repasse.chavePixCriptografadaSnapshot,
          });

          const atualizado = await repository.marcarLiquidadoPix(
            repasse.id,
            transferencia.codigoEndToEndBacen,
            transferencia.liquidadoEm,
          );

          liquidados.push({
            repasseId: atualizado.id,
            subpedidoId: atualizado.subpedidoId,
            valorLiquidoArtesao: atualizado.valorLiquidoArtesao,
            idempotencyKey: atualizado.idempotencyKey,
            codigoEndToEndBacen: atualizado.codigoEndToEndBacen ?? transferencia.codigoEndToEndBacen,
          });
        } catch {
          falhas += 1;
        }
      }

      return {
        executadaEm: referencia.toISOString(),
        avaliados: elegiveis.length,
        liquidados: liquidados.length,
        falhas,
        repassesLiquidados: liquidados,
      };
    },

    async listarExtratoAtelie(atelieId: string): Promise<ExtratoRepassesAtelie> {
      const lista = await repository.listarRepassesDoAtelie(atelieId);

      let totalRetidoCustodia = 0;
      let totalCongeladoDisputa = 0;
      let totalLiquidadoPix = 0;
      let totalComissaoPlataforma = 0;

      const itens = lista.map((item) => {
        totalComissaoPlataforma += item.valorComissaoPlataforma;
        if (item.status === 'RETIDO_EM_CUSTODIA') {
          totalRetidoCustodia += item.valorLiquidoArtesao;
        } else if (item.status === 'CONGELADO_POR_DISPUTA') {
          totalCongeladoDisputa += item.valorLiquidoArtesao;
        } else if (item.status === 'LIQUIDADO_PIX') {
          totalLiquidadoPix += item.valorLiquidoArtesao;
        }

        // Nunca expõe o ciphertext bruto da Chave Pix no payload do extrato
        const { chavePixCriptografadaSnapshot: _omit, ...publico } = item;
        return publico;
      });

      return {
        resumo: {
          totalRetidoCustodia: arredondarMoeda(totalRetidoCustodia),
          totalCongeladoDisputa: arredondarMoeda(totalCongeladoDisputa),
          totalLiquidadoPix: arredondarMoeda(totalLiquidadoPix),
          totalComissaoPlataforma: arredondarMoeda(totalComissaoPlataforma),
          quantidadeRepasses: itens.length,
        },
        itens,
      };
    },
  };
}

export const repassePixService = createRepassePixService();
