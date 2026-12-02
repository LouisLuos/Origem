import { z } from 'zod';
import {
  DISPUTA_ERROR_CODES,
  type DecisaoArbitragem,
  type FotoEvidenciaDisputa,
  type TipoFotoEvidenciaDisputa,
} from '../repositories/contracts/disputas.contracts.js';
import { AppError } from '../utils/AppError.js';

const TIPOS_FOTO_OBRIGATORIOS: readonly TipoFotoEvidenciaDisputa[] = [
  'EMBALAGEM_EXTERNA',
  'ETIQUETA',
  'PECA_DANIFICADA',
];

const DATA_IMAGE_REGEX = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\s]+$/i;
const URL_HTTP_OU_RELATIVA_REGEX = /^(https?:\/\/[^\s]+|\/uploads\/[^\s]+)$/i;

const fotoEvidenciaSchema = z.object({
  tipo: z.enum(['EMBALAGEM_EXTERNA', 'ETIQUETA', 'PECA_DANIFICADA']),
  url: z
    .string()
    .trim()
    .min(1, 'URL ou imagem base64 da evidência é obrigatória.')
    .refine(
      (val) => URL_HTTP_OU_RELATIVA_REGEX.test(val) || DATA_IMAGE_REGEX.test(val),
      'Cada foto de evidência deve ser uma URL válida ou imagem base64 (JPEG, PNG ou WebP).',
    ),
  descricao: z.string().trim().max(200).optional(),
});

const abrirDisputaSchema = z.object({
  subpedidoId: z.string().uuid('Identificador do subpedido deve ser um UUID válido.'),
  motivo: z
    .string()
    .trim()
    .min(5, 'Informe o motivo da avaria (mínimo 5 caracteres).')
    .max(120, 'O motivo pode ter no máximo 120 caracteres.'),
  descricao: z
    .string()
    .trim()
    .min(15, 'Descreva o dano ocorrido no transporte (mínimo 15 caracteres).')
    .max(2000, 'A descrição pode ter no máximo 2000 caracteres.'),
  fotosEvidencia: z
    .array(fotoEvidenciaSchema)
    .min(3, 'Anexe ao menos 3 fotos: embalagem externa, etiqueta e peça danificada.')
    .max(8, 'Limite máximo de 8 fotos por sinistro.'),
});

const arbitrarDisputaSchema = z
  .object({
    decisao: z.enum(['FAVORAVEL_SEGURO', 'REJEITADA']),
    embalagemAdequada: z.boolean(),
    danoTransportadora: z.boolean(),
    laudoAdministrativo: z
      .string()
      .trim()
      .min(20, 'O laudo administrativo deve conter ao menos 20 caracteres.')
      .max(3000, 'O laudo administrativo pode ter no máximo 3000 caracteres.'),
  })
  .superRefine((data, ctx) => {
    if (data.decisao === 'FAVORAVEL_SEGURO' && (!data.embalagemAdequada || !data.danoTransportadora)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['decisao'],
        message:
          'A resolução favorável coberta pelo seguro exige comprovação de embalagem adequada e dano por impacto da transportadora.',
      });
    }
  });

export interface AbrirDisputaValidada {
  readonly subpedidoId: string;
  readonly motivo: string;
  readonly descricao: string;
  readonly fotosEvidencia: readonly FotoEvidenciaDisputa[];
}

export interface ArbitrarDisputaValidada {
  readonly decisao: DecisaoArbitragem;
  readonly embalagemAdequada: boolean;
  readonly danoTransportadora: boolean;
  readonly laudoAdministrativo: string;
}

export function validarAberturaDisputa(payload: unknown): AbrirDisputaValidada {
  const parsed = abrirDisputaSchema.safeParse(payload);
  if (!parsed.success) {
    const primeiraMensagem = parsed.error.issues[0]?.message ?? 'Dados inválidos para abertura de sinistro.';
    throw new AppError(primeiraMensagem, 400);
  }

  const tiposPresentes = new Set(parsed.data.fotosEvidencia.map((f) => f.tipo));
  const faltantes = TIPOS_FOTO_OBRIGATORIOS.filter((tipo) => !tiposPresentes.has(tipo));

  if (faltantes.length > 0) {
    throw new AppError(
      `É obrigatório anexar fotos da embalagem externa, da etiqueta e da peça danificada. Faltando: ${faltantes.join(', ')}.`,
      400,
      DISPUTA_ERROR_CODES.FOTOS_OBRIGATORIAS_INCOMPLETAS,
    );
  }

  return parsed.data;
}

export function validarArbitragemDisputa(payload: unknown): ArbitrarDisputaValidada {
  const parsed = arbitrarDisputaSchema.safeParse(payload);
  if (!parsed.success) {
    const primeiraMensagem = parsed.error.issues[0]?.message ?? 'Dados inválidos para arbitragem do sinistro.';
    throw new AppError(primeiraMensagem, 400);
  }

  return parsed.data;
}
