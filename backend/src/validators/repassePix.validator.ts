import { z } from 'zod';
import { AppError } from '../utils/AppError.js';

const confirmacaoEntregaSchema = z.object({
  dataEntrega: z
    .string()
    .datetime({ offset: true, message: 'dataEntrega deve estar em formato ISO-8601 válido.' })
    .optional(),
});

const congelamentoDisputaSchema = z.object({
  motivo: z
    .string()
    .trim()
    .min(5, 'Informe o motivo do congelamento (mínimo 5 caracteres).')
    .max(255, 'O motivo pode ter no máximo 255 caracteres.'),
});

export function validarConfirmacaoEntrega(payload: unknown): { readonly dataEntrega?: Date } {
  const parsed = confirmacaoEntregaSchema.safeParse(payload ?? {});
  if (!parsed.success) {
    throw new AppError(
      parsed.error.issues[0]?.message ?? 'Dados inválidos para confirmação de entrega.',
      400,
    );
  }
  return {
    ...(parsed.data.dataEntrega ? { dataEntrega: new Date(parsed.data.dataEntrega) } : {}),
  };
}

export function validarCongelamentoDisputa(payload: unknown): { readonly motivo: string } {
  const parsed = congelamentoDisputaSchema.safeParse(payload);
  if (!parsed.success) {
    throw new AppError(
      parsed.error.issues[0]?.message ?? 'Motivo inválido para congelamento do repasse.',
      400,
    );
  }
  return parsed.data;
}
