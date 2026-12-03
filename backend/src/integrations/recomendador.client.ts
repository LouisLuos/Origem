import { env } from '../config/env.js';

export interface ItemRecomendadorExterno {
  readonly productId: string;
  readonly rank: number;
  readonly score: number;
  readonly similaridade: number;
  readonly coocorrencia: number;
  readonly motivos: readonly string[];
}

export type ResultadoRecomendadorExterno =
  | {
      readonly disponivel: true;
      readonly modelo: string;
      readonly items: readonly ItemRecomendadorExterno[];
    }
  | {
      readonly disponivel: false;
      readonly motivo: string;
    };

export interface RecomendadorClient {
  recomendar(produtoId: string, limite: number): Promise<ResultadoRecomendadorExterno>;
}

interface BentoItemRaw {
  product_id?: unknown;
  rank?: unknown;
  score?: unknown;
  similaridade?: unknown;
  coocorrencia?: unknown;
  motivos?: unknown;
}

interface BentoResponseRaw {
  modelo?: unknown;
  items?: unknown;
}

/**
 * Cliente HTTP para o serviço Python BentoML (`ia-recomendador`) usando `IA_RECOMENDADOR_URL`.
 * Opera com timeout curto (fail-fast) para não degradar o tempo de resposta da página de produto.
 */
export function createHttpRecomendadorClient(options?: {
  readonly baseUrl?: string;
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
}): RecomendadorClient {
  const baseUrl = (options?.baseUrl ?? env.IA_RECOMENDADOR_URL).replace(/\/+$/, '');
  const timeoutMs = options?.timeoutMs ?? 2500;
  const fetchImpl = options?.fetchImpl ?? fetch;

  return {
    async recomendar(produtoId, limite): Promise<ResultadoRecomendadorExterno> {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetchImpl(`${baseUrl}/recomendar`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ produto_id: produtoId, limite }),
          signal: controller.signal,
        });

        if (response.status === 404) {
          return { disponivel: false, motivo: 'PRODUTO_FORA_DO_INDICE_IA' };
        }
        if (!response.ok) {
          return { disponivel: false, motivo: `HTTP_${response.status}` };
        }

        const payload = (await response.json()) as BentoResponseRaw;
        const rawItems = Array.isArray(payload.items) ? (payload.items as BentoItemRaw[]) : [];
        const items: ItemRecomendadorExterno[] = rawItems
          .filter((item): item is BentoItemRaw & { product_id: string } => typeof item.product_id === 'string')
          .map((item, idx) => ({
            productId: item.product_id,
            rank: typeof item.rank === 'number' ? item.rank : idx + 1,
            score: typeof item.score === 'number' ? item.score : 0,
            similaridade: typeof item.similaridade === 'number' ? item.similaridade : 0,
            coocorrencia: typeof item.coocorrencia === 'number' ? item.coocorrencia : 0,
            motivos: Array.isArray(item.motivos)
              ? item.motivos.filter((m): m is string => typeof m === 'string')
              : [],
          }));

        return {
          disponivel: true,
          modelo: typeof payload.modelo === 'string' ? payload.modelo : 'origem-recomendador',
          items,
        };
      } catch (err) {
        const motivo =
          err instanceof Error && err.name === 'AbortError'
            ? 'TIMEOUT_SERVICO_IA'
            : 'SERVICO_IA_INDISPONIVEL';
        return { disponivel: false, motivo };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

export const httpRecomendadorClient = createHttpRecomendadorClient();
