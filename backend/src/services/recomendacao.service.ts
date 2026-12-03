import {
  httpRecomendadorClient,
  type RecomendadorClient,
} from '../integrations/recomendador.client.js';
import type { ProdutoPublico } from '../repositories/produto.repository.js';
import { produtoService, type ProdutoService } from './produto.service.js';
import { AppError } from '../utils/AppError.js';

export type OrigemRecomendacao = 'servico_ia_bentoml' | 'fallback_academico_backend';

export interface ProdutoRecomendado extends ProdutoPublico {
  readonly rank: number;
  readonly score: number;
  readonly similaridade: number;
  readonly coocorrencia: number;
  readonly motivos: readonly string[];
}

export interface ResultadoRecomendacoes {
  readonly produtoBaseId: string;
  readonly origem: OrigemRecomendacao;
  readonly fallbackUtilizado: boolean;
  readonly modelo: string;
  readonly aviso: string | null;
  readonly dados: readonly ProdutoRecomendado[];
}

export interface RecomendacaoService {
  recomendarParaProduto(produtoId: string, limite?: number): Promise<ResultadoRecomendacoes>;
}

export interface RecomendacaoServiceDeps {
  readonly produtos?: Pick<ProdutoService, 'buscarPorId' | 'listar'>;
  readonly recomendadorClient?: RecomendadorClient;
}

const LIMITE_PADRAO = 4;
const LIMITE_MAXIMO = 6;

function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function faixaPreco(preco: number): number {
  if (preco <= 100) return 1;
  if (preco <= 250) return 2;
  if (preco <= 500) return 3;
  return 4;
}

/**
 * Fallback acadêmico determinístico baseado em conteúdo (técnica, polo cultural e faixa de preço).
 * Usado exclusivamente quando `ia-recomendador` está indisponível ou a peça UUID ainda não consta no índice sintético.
 */
function calcularFallbackAcademico(
  base: ProdutoPublico,
  candidatos: readonly ProdutoPublico[],
  limite: number,
): ProdutoRecomendado[] {
  const tecnicaBase = normalizar(base.technique);
  const poloBase = normalizar(base.hub);
  const faixaBase = faixaPreco(base.price);

  const pontuados = candidatos
    .filter((item) => item.id !== base.id && item.active !== false && item.stock > 0)
    .map((item) => {
      const motivos: string[] = [];
      let score = 0;

      if (tecnicaBase && normalizar(item.technique) === tecnicaBase) {
        score += 0.6;
        motivos.push('mesma_tecnica');
      }
      if (poloBase && normalizar(item.hub) === poloBase) {
        score += 0.3;
        motivos.push('mesmo_polo');
      }
      if (faixaPreco(item.price) === faixaBase) {
        score += 0.1;
        motivos.push('faixa_preco_similar');
      }

      return { item, score: Number(score.toFixed(4)), motivos };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title))
    .slice(0, limite);

  return pontuados.map((entry, idx) => ({
    ...entry.item,
    rank: idx + 1,
    score: entry.score,
    similaridade: entry.score,
    coocorrencia: 0,
    motivos: entry.motivos,
  }));
}

export function createRecomendacaoService(deps?: RecomendacaoServiceDeps): RecomendacaoService {
  const produtos = deps?.produtos ?? produtoService;
  const recomendadorClient = deps?.recomendadorClient ?? httpRecomendadorClient;

  return {
    async recomendarParaProduto(produtoId, limiteBruto = LIMITE_PADRAO) {
      const limite = Math.min(LIMITE_MAXIMO, Math.max(1, Math.trunc(limiteBruto || LIMITE_PADRAO)));
      const base = await produtos.buscarPorId(produtoId);
      if (!base) {
        throw new AppError(`Produto com id '${produtoId}' não encontrado.`, 404);
      }

      const catalogoCompleto = (await produtos.listar({ page: 1, limit: 100 })).dados;
      const porId = new Map(catalogoCompleto.map((item) => [item.id, item]));

      const respostaIa = await recomendadorClient.recomendar(produtoId, limite);
      if (respostaIa.disponivel) {
        const recomendadosReais: ProdutoRecomendado[] = [];
        for (const itemIa of respostaIa.items) {
          const produto = porId.get(itemIa.productId);
          if (!produto || produto.id === base.id || produto.stock <= 0 || produto.active === false) {
            continue;
          }
          recomendadosReais.push({
            ...produto,
            rank: recomendadosReais.length + 1,
            score: itemIa.score,
            similaridade: itemIa.similaridade,
            coocorrencia: itemIa.coocorrencia,
            motivos: itemIa.motivos,
          });
          if (recomendadosReais.length >= limite) break;
        }

        if (recomendadosReais.length > 0) {
          return {
            produtoBaseId: base.id,
            origem: 'servico_ia_bentoml',
            fallbackUtilizado: false,
            modelo: respostaIa.modelo,
            aviso: null,
            dados: recomendadosReais,
          };
        }
      }

      const fallbackDados = calcularFallbackAcademico(base, catalogoCompleto, limite);
      const motivoFallback = respostaIa.disponivel
        ? 'Nenhuma recomendação disponível em estoque no catálogo atual.'
        : `Serviço ia-recomendador (${respostaIa.motivo}) indisponível ou peça fora do índice sintético; aplicado fallback acadêmico controlado no backend.`;

      return {
        produtoBaseId: base.id,
        origem: 'fallback_academico_backend',
        fallbackUtilizado: true,
        modelo: 'fallback-academico-conteudo-v1',
        aviso: motivoFallback,
        dados: fallbackDados,
      };
    },
  };
}

export const recomendacaoService = createRecomendacaoService();
