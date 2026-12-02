import {
  repassePixService,
  type RepassePixService,
  type ResultadoJobLiquidacaoPix,
} from '../services/repassePix.service.js';

const INTERVALO_PADRAO_DIARIO_MS = 24 * 60 * 60 * 1000;

export interface AgendadorLiquidacaoPixDeps {
  readonly service?: RepassePixService;
  readonly intervaloMs?: number;
  readonly onResult?: (resultado: ResultadoJobLiquidacaoPix) => void;
  readonly onError?: (err: unknown) => void;
}

/**
 * Job financeiro diário de liquidação automatizada via Pix (HU-14 Cenário 3 / T-CUS-03).
 * Percorre repasses em `RETIDO_EM_CUSTODIA` com `data_previsao_liberacao <= agora` e sem disputas,
 * executando transferências com `Idempotency-Key` e gravando o código End-to-End do BACEN.
 */
export function iniciarJobDiarioLiquidacaoPix(deps?: AgendadorLiquidacaoPixDeps): {
  readonly executarAgora: () => Promise<ResultadoJobLiquidacaoPix>;
  readonly parar: () => void;
} {
  const service = deps?.service ?? repassePixService;
  const intervaloMs = deps?.intervaloMs ?? INTERVALO_PADRAO_DIARIO_MS;

  let emExecucao = false;

  const executarAgora = async (): Promise<ResultadoJobLiquidacaoPix> => {
    if (emExecucao) {
      return {
        executadaEm: new Date().toISOString(),
        avaliados: 0,
        liquidados: 0,
        falhas: 0,
        repassesLiquidados: [],
      };
    }

    emExecucao = true;
    try {
      const resultado = await service.executarRotinaDiariaLiquidacao();
      deps?.onResult?.(resultado);
      return resultado;
    } catch (err) {
      deps?.onError?.(err);
      throw err;
    } finally {
      emExecucao = false;
    }
  };

  const timer = setInterval(() => {
    void executarAgora().catch(() => {
      // Erros já repassados a deps.onError; não derruba o processo do servidor
    });
  }, intervaloMs);
  timer.unref();

  return {
    executarAgora,
    parar: () => clearInterval(timer),
  };
}
