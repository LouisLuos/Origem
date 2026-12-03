import { z } from 'zod';
import {
  createIdParamSchema,
  optionalTextListQuery,
  optionalTextQuery,
  paginationQueryFields,
} from './request.validator.js';

/**
 * Schema de validação da query string de listagem de produtos (`GET /api/v1/produtos`).
 */
export const listarProdutosQuerySchema = z.object({
  ...paginationQueryFields,
  technique: optionalTextQuery('technique'),
  hub: optionalTextQuery('hub'),
});

/**
 * Schema de validação da busca textual FTS e filtros dinâmicos do catálogo
 * (`GET /api/v1/catalogo` e alias `GET /api/catalogo` — HU-07 / TC06).
 * `polo` e `tipologia` aceitam seleção múltipla com o parâmetro repetido
 * (`?polo=Caruaru&polo=Tracunhaém`); `hub` e `technique` são aliases somados à lista.
 */
export const listarCatalogoQuerySchema = z
  .object({
    ...paginationQueryFields,
    q: optionalTextQuery('q'),
    polo: optionalTextListQuery('polo'),
    hub: optionalTextListQuery('hub'),
    tipologia: optionalTextListQuery('tipologia'),
    technique: optionalTextListQuery('technique'),
  })
  .transform(({ polo, hub, tipologia, technique, ...rest }) => ({
    ...rest,
    polos: unirSemDuplicatas(polo, hub),
    tipologias: unirSemDuplicatas(tipologia, technique),
  }));

function unirSemDuplicatas(principal: string[], alias: string[]): string[] {
  const vistos = new Set(principal.map((v) => v.toLowerCase()));
  return [...principal, ...alias.filter((v) => !vistos.has(v.toLowerCase()))];
}

/**
 * Schema de validação da query string de listagem de artesãos (`GET /api/v1/artesaos`).
 * Mantém o alias `nome` para retrocompatibilidade com consumidores que não enviam `q`.
 */
export const listarArtesaosQuerySchema = z
  .object({
    ...paginationQueryFields,
    q: optionalTextQuery('q'),
    nome: optionalTextQuery('nome'),
    hub: optionalTextQuery('hub'),
    technique: optionalTextQuery('technique'),
  })
  .transform(({ nome, q, ...rest }) => ({
    ...rest,
    q: q ?? nome,
  }));

export const produtoIdParamSchema = createIdParamSchema('produto');
export const artesaoIdParamSchema = createIdParamSchema('artesão');

export const recomendacoesQuerySchema = z.object({
  limite: z.preprocess(
    (v) => (v === undefined || v === '' ? undefined : v),
    z.coerce
      .number({ message: 'O parâmetro limite deve ser um número inteiro.' })
      .int('O parâmetro limite deve ser um número inteiro.')
      .min(1, 'O parâmetro limite deve ser no mínimo 1.')
      .max(6, 'O parâmetro limite deve ser no máximo 6.')
      .optional(),
  ),
});
