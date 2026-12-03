import { z } from 'zod';

export const devolucaoSubpedidoIdParamSchema = z.object({
  subpedidoId: z.string().trim().uuid('Identificador do subpedido deve ser um UUID válido.'),
});

/**
 * CDC Art. 49 garante o direito de arrependimento imotivado em até 7 dias corridos.
 * Por isso, qualquer observação do comprador é estritamente opcional.
 */
export const solicitarDevolucaoBodySchema = z
  .object({
    observacao: z
      .string()
      .trim()
      .max(500, 'A observação opcional deve ter no máximo 500 caracteres.')
      .optional(),
  })
  .optional()
  .transform((val) => ({
    observacao: val?.observacao && val.observacao.length > 0 ? val.observacao : null,
  }));

export const confirmarRetornoFisicoBodySchema = z.object({
  codigoRastreioReverso: z
    .string()
    .trim()
    .min(5, 'Informe o código de rastreio reverso dos Correios.')
    .max(80, 'Código de rastreio reverso excede o limite permitido.'),
  // Obrigatório: o estorno integral exige confirmação explícita de que o pacote voltou íntegro.
  pacoteIntegro: z.boolean({ error: 'Informe explicitamente se o pacote retornou íntegro.' }),
});

export type SolicitarDevolucaoBody = z.infer<typeof solicitarDevolucaoBodySchema>;
export type ConfirmarRetornoFisicoBody = z.infer<typeof confirmarRetornoFisicoBodySchema>;
