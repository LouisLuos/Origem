import { env } from '../config/env.js';
import { produtoRepository, type ProdutoPublico } from '../repositories/produto.repository.js';
import { AppError } from '../utils/AppError.js';

export type OrigemRecomendacao = 'ia' | 'fallback_academico';

export interface ProdutoRecomendado extends ProdutoPublico {
  readonly score: number;
  readonly similaridade?: number;
  readonly coocorrencia?: number;
  readonly motivos: readonly string[];
}

export interface ResultadoRecomendacoes {
  readonly produtoId: string;
  readonly origem: OrigemRecomendacao;
  readonly fallback: boolean;
  readonly modelo: string | null;
  readonly motivoFallback: string | null;
  readonly total: number;
  readonly dados: readonly ProdutoRecomendado[];
}

export interface CatalogoRecomendacaoRepository {
  findAll(): Promise<ProdutoPublico[]>;
  findById(id: string): Promise<ProdutoPublico | null>;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface RecomendacaoServiceDeps {
  readonly repository?: CatalogoRecomendacaoRepository;
  readonly iaBaseUrl?: string;
  readonly timeoutMs?: number;
  readonly fetchFn?: FetchLike;
}

interface BentoRecommendationItem {
  readonly product_id?: string;
  readonly similaridade?: number;
  readonly coocorrencia?: number;
  readonly score?: number;
  readonly motivos?: unknown;
}

interface BentoRecommendationPayload {
  readonly modelo?: string;
  readonly items?: readonly BentoRecommendationItem[];
}

const LIMITE_PADRAO = 4;
const LIMITE_MAXIMO = 6;

function normalizarTexto(valor: string): string {
  return valor
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function mesmaFaixaPreco(precoA: number, precoB: number): boolean {
  if (precoA <= 0 || precoB <= 0) return false;
  const maior = Math.max(precoA, precoB);
  const menor = Math.min(precoA, precoB);
  return menor / maior >= 0.6;
}

function calcularFallbackAcademico(
  alvo: ProdutoPublico,
  catalogo: readonly ProdutoPublico[],
  limite: number,
): ProdutoRecomendado[] {
  const tecnicaAlvo = normalizarTexto(alvo.technique);
  const poloAlvo = normalizarTexto(alvo.hub);

  const candidatos = catalogo
    .filter((item) => item.id !== alvo.id && item.active && item.stock > 0)
    .map((item) => {
      const mesmaTecnica = tecnicaAlvo.length > 0 && normalizarTexto(item.technique) === tecnicaAlvo;
      const mesmoPolo = poloAlvo.length > 0 && normalizarTexto(item.hub) === poloAlvo;
      const faixaSimilar = mesmaFaixaPreco(alvo.price, item.price);

      let score = 0;
      const motivos: string[] = [];

      if (mesmaTecnica) {
        score += 0.55;
        motivos.push('mesma_tecnica');
      }
      if (mesmoPolo) {
        score += 0.35;
        motivos.push('mesmo_polo');
      }
      if (faixaSimilar) {
        score += 0.1;
        motivos.push('faixa_preco_similar');
      }
      if (motivos.length === 0) {
        score = 0.05;
        motivos.push('descoberta_catalogo');
      }

      return {
        ...item,
        score: Number(score.toFixed(4)),
        similaridade: Number(score.toFixed(4)),
        motivos,
      } satisfies ProdutoRecomendado;
    });

  // Prioriza afinidade real (técnica ou polo); completa com demais peças disponíveis se necessário.
  const afins = candidatos
    .filter((item) => item.motivos.includes('mesma_tecnica') || item.motivos.includes('mesmo_polo'))
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, 'pt-BR'));

  if (afins.length >= limite) {
    return afins.slice(0, limite);
  }

  const idsAfins = new Set(afins.map((item) => item.id));
  const complementares = candidatos
    .filter((item) => !idsAfins.has(item.id))
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, 'pt-BR'));

  return [...afins, ...complementares].slice(0, limite);
}

export interface RecomendacaoService {
  recomendar(produtoId: string, limite?: number): Promise<ResultadoRecomendacoes>;
}

/**
 * Integração do módulo de recomendação (HU-24):
 * 1. Consulta o serviço `ia-recomendador` (BentoML) via `IA_RECOMENDADOR_URL` com timeout.
 * 2. Se o serviço estiver indisponível, expirar por timeout ou não conhecer o produto (ex.: UUID
 *    recém-cadastrado no PostgreSQL), aciona automaticamente o fallback acadêmico determinístico.
 * 3. Retorna explicitamente `origem: 'ia' | 'fallback_academico'` e `fallback: boolean`.
 */
export function createRecomendacaoService(deps: RecomendacaoServiceDeps = {}): RecomendacaoService {
  const repository = deps.repository ?? produtoRepository;
  const iaBaseUrl = (deps.iaBaseUrl ?? env.IA_RECOMENDADOR_URL).replace(/\/+$/, '');
  const timeoutMs = Math.max(100, deps.timeoutMs ?? env.IA_RECOMENDADOR_TIMEOUT_MS);
  const fetchFn: FetchLike = deps.fetchFn ?? ((url, init) => fetch(url, init));

  return {
    async recomendar(produtoId: string, limiteSolicitado = LIMITE_PADRAO): Promise<ResultadoRecomendacoes> {
      const limite = Math.min(LIMITE_MAXIMO, Math.max(1, Math.floor(limiteSolicitado)));
      const alvo = await repository.findById(produtoId);

      if (!alvo) {
        throw new AppError(`Produto com id '${produtoId}' não encontrado.`, 404, 'PRODUTO_NAO_ENCONTRADO');
      }

      const catalogo = await repository.findAll();
      const mapaCatalogo = new Map(catalogo.map((item) => [item.id, item]));

      let motivoFallback = 'servico_indisponivel';

      try {
        const response = await fetchFn(`${iaBaseUrl}/recomendar`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ produto_id: produtoId, limite }),
          signal: AbortSignal.timeout(timeoutMs),
        });

        if (response.ok) {
          const payload = (await response.json()) as BentoRecommendationPayload | null;
          const rawItems = Array.isArray(payload?.items) ? payload.items : [];

          const recomendadosIa: ProdutoRecomendado[] = [];
          for (const raw of rawItems) {
            if (!raw?.product_id || raw.product_id === alvo.id) continue;
            const produto = mapaCatalogo.get(raw.product_id);
            if (!produto || !produto.active || produto.stock <= 0) continue;

            const motivos = Array.isArray(raw.motivos)
              ? raw.motivos.filter((m: unknown): m is string => typeof m === 'string' && m.trim().length > 0)
              : [];

            recomendadosIa.push({
              ...produto,
              score: typeof raw.score === 'number' && Number.isFinite(raw.score) ? raw.score : 0,
              ...(typeof raw.similaridade === 'number' ? { similaridade: raw.similaridade } : {}),
              ...(typeof raw.coocorrencia === 'number' ? { coocorrencia: raw.coocorrencia } : {}),
              motivos,
            });
          }

          if (recomendadosIa.length > 0) {
            const limitados = recomendadosIa.slice(0, limite);
            return {
              produtoId: alvo.id,
              origem: 'ia',
              fallback: false,
              modelo: typeof payload?.modelo === 'string' ? payload.modelo : 'origem-recomendador',
              motivoFallback: null,
              total: limitados.length,
              dados: limitados,
            };
          }

          motivoFallback = 'ia_sem_correspondencia_no_catalogo';
        } else if (response.status === 404) {
          motivoFallback = 'produto_ausente_no_modelo_ia';
        } else {
          motivoFallback = `ia_http_${response.status}`;
        }
      } catch (err) {
        const isTimeout =
          err instanceof Error &&
          (err.name === 'TimeoutError' ||
            err.name === 'AbortError' ||
            /timeout|aborted/i.test(err.message));
        motivoFallback = isTimeout ? 'timeout_ia' : 'servico_ia_indisponivel';
      }

      const dadosFallback = calcularFallbackAcademico(alvo, catalogo, limite);
      return {
        produtoId: alvo.id,
        origem: 'fallback_academico',
        fallback: true,
        modelo: null,
        motivoFallback,
        total: dadosFallback.length,
        dados: dadosFallback,
      };
    },
  };
}

export const recomendacaoService: RecomendacaoService = createRecomendacaoService();
