import { z } from 'zod';

export const MAX_PAGE_LIMIT = 100;

interface ValidationContext {
  addIssue: (issue: { code: 'custom'; message: string }) => void;
}

const INVALID_QUERY_VALUE = Symbol('INVALID_QUERY_VALUE');

function failValidation(ctx: ValidationContext, message: string): never {
  ctx.addIssue({ code: 'custom', message });
  return z.NEVER;
}

function extractOptionalQueryString(
  val: unknown,
  ctx: ValidationContext,
  invalidTypeMessage: string,
): string | undefined | typeof INVALID_QUERY_VALUE {
  if (val === undefined) {
    return undefined;
  }

  if (typeof val !== 'string') {
    ctx.addIssue({ code: 'custom', message: invalidTypeMessage });
    return INVALID_QUERY_VALUE;
  }

  return val.trim() === '' ? undefined : val;
}

/**
 * Valida parâmetros inteiros positivos opcionais vindos de query strings HTTP.
 * Strings vazias ou ausentes são convertidas para `undefined`; arrays, objetos,
 * textos não numéricos, decimais ou valores fora do intervalo geram `ZodError`.
 */
export function optionalPositiveIntQuery(fieldName: string, max?: number) {
  const rangeMsg =
    max !== undefined
      ? `O parâmetro '${fieldName}' deve ser um número inteiro entre 1 e ${max}.`
      : `O parâmetro '${fieldName}' deve ser um número inteiro maior ou igual a 1.`;

  return z.unknown().optional().transform((val, ctx): number | undefined => {
    const raw = extractOptionalQueryString(val, ctx, rangeMsg);
    if (raw === INVALID_QUERY_VALUE) {
      return z.NEVER;
    }
    if (raw === undefined) {
      return undefined;
    }

    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) {
      return failValidation(ctx, rangeMsg);
    }

    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed) || parsed < 1 || (max !== undefined && parsed > max)) {
      return failValidation(ctx, rangeMsg);
    }

    return parsed;
  });
}

/**
 * Valida parâmetros textuais opcionais vindos de query strings HTTP.
 * Aceita apenas texto único; valores vazios ou compostos apenas por espaços viram `undefined`.
 */
export function optionalTextQuery(fieldName: string) {
  const typeMsg = `O parâmetro '${fieldName}' deve ser um texto único.`;

  return z.unknown().optional().transform((val, ctx): string | undefined => {
    const raw = extractOptionalQueryString(val, ctx, typeMsg);
    return raw === INVALID_QUERY_VALUE ? z.NEVER : raw;
  });
}

export const MAX_QUERY_LIST_ITEMS = 20;
export const MAX_QUERY_LIST_ITEM_LENGTH = 80;

/**
 * Valida parâmetros textuais de seleção múltipla vindos de query strings HTTP.
 * Aceita o parâmetro repetido (`?polo=A&polo=B`) ou um único valor. Itens vazios são
 * descartados e duplicatas (sem diferenciar maiúsculas) removidas; nenhuma vírgula é
 * interpretada, pois valores homologados podem conter pontuação. Retorna `[]` se ausente.
 */
export function optionalTextListQuery(fieldName: string) {
  const typeMsg = `O parâmetro '${fieldName}' deve ser texto ou uma lista de textos.`;
  const maxItemsMsg = `O parâmetro '${fieldName}' aceita no máximo ${MAX_QUERY_LIST_ITEMS} valores.`;
  const maxLengthMsg = `Cada valor de '${fieldName}' deve ter no máximo ${MAX_QUERY_LIST_ITEM_LENGTH} caracteres.`;

  return z.unknown().optional().transform((val, ctx): string[] => {
    if (val === undefined) {
      return [];
    }

    const brutos = Array.isArray(val) ? val : [val];
    if (!brutos.every((item): item is string => typeof item === 'string')) {
      return failValidation(ctx, typeMsg);
    }

    const valores: string[] = [];
    const vistos = new Set<string>();
    for (const bruto of brutos) {
      const valor = bruto.trim();
      if (valor === '') continue;
      if (valor.length > MAX_QUERY_LIST_ITEM_LENGTH) {
        return failValidation(ctx, maxLengthMsg);
      }
      const chave = valor.toLowerCase();
      if (vistos.has(chave)) continue;
      vistos.add(chave);
      valores.push(valor);
    }

    if (valores.length > MAX_QUERY_LIST_ITEMS) {
      return failValidation(ctx, maxItemsMsg);
    }

    return valores;
  });
}

/**
 * Campos de paginação compartilhados pelos endpoints de listagem da API.
 */
export const paginationQueryFields = {
  page: optionalPositiveIntQuery('page'),
  limit: optionalPositiveIntQuery('limit', MAX_PAGE_LIMIT),
};

/**
 * Cria um schema Zod para extração e validação de parâmetros de rota `:id`.
 */
export function createIdParamSchema(resourceLabel: string) {
  const requiredMsg = `Identificador do ${resourceLabel} é obrigatório.`;

  return z.object({
    id: z.unknown().transform((val, ctx): string => {
      if (typeof val !== 'string' || val.trim() === '') {
        return failValidation(ctx, requiredMsg);
      }

      return val.trim();
    }),
  });
}
