import { z } from 'zod';
import {
  TIPOS_IMAGEM_ARTESAO,
  type TipoImagemArtesao,
} from '../repositories/contracts/artesaoImagens.contracts.js';
import type { TipoMimeFotoPeca } from '../repositories/contracts/pecas.contracts.js';
import {
  decodificarBase64Estrito,
  detectarTipoMimeImagem,
  FOTO_PECA_MAX_BASE64_CHARS,
  FOTO_PECA_MAX_BYTES,
  isTipoMimeFotoPeca,
} from '../utils/fotoPeca.util.js';

/** Limite técnico (a coluna é `varchar` sem tamanho): suficiente para descrever a imagem. */
export const TEXTO_ALTERNATIVO_IMAGEM_MAX = 200;

export const tipoImagemArtesaoParamSchema = z.object({
  tipo: z.unknown().transform((val, ctx): TipoImagemArtesao => {
    if (!(TIPOS_IMAGEM_ARTESAO as readonly unknown[]).includes(val)) {
      ctx.addIssue({ code: 'custom', message: "Tipo de imagem inválido. Use 'foto' ou 'capa'." });
      return z.NEVER;
    }
    return val as TipoImagemArtesao;
  }),
});

export interface ImagemArtesaoValidada {
  readonly conteudo: Buffer;
  readonly tipoMime: TipoMimeFotoPeca;
  readonly textoAlternativo: string | null;
}

const LIMITE_MB = FOTO_PECA_MAX_BYTES / (1024 * 1024);

/**
 * Corpo de `PUT /artesaos/me/imagens/:tipo`: uma imagem JPEG ou PNG em base64 puro
 * (sem prefixo `data:`), de até 5 MB, com texto alternativo opcional.
 */
export const enviarImagemArtesaoBodySchema = z.unknown().transform((val, ctx): ImagemArtesaoValidada => {
  if (typeof val !== 'object' || val === null || Array.isArray(val)) {
    ctx.addIssue({ code: 'custom', message: 'Envie a imagem no corpo da requisição.' });
    return z.NEVER;
  }
  const { tipoMime, conteudoBase64, textoAlternativo } = val as Record<string, unknown>;

  if (!isTipoMimeFotoPeca(tipoMime)) {
    ctx.addIssue({ code: 'custom', message: 'Formato não suportado (use JPEG ou PNG).' });
    return z.NEVER;
  }
  if (typeof conteudoBase64 !== 'string' || conteudoBase64.length === 0) {
    ctx.addIssue({ code: 'custom', message: 'Conteúdo da imagem ausente.' });
    return z.NEVER;
  }
  if (conteudoBase64.length > FOTO_PECA_MAX_BASE64_CHARS) {
    ctx.addIssue({ code: 'custom', message: `A imagem excede o tamanho máximo de ${LIMITE_MB} MB.` });
    return z.NEVER;
  }

  const conteudo = decodificarBase64Estrito(conteudoBase64);
  if (!conteudo) {
    ctx.addIssue({ code: 'custom', message: 'Conteúdo da imagem inválido.' });
    return z.NEVER;
  }
  if (conteudo.length > FOTO_PECA_MAX_BYTES) {
    ctx.addIssue({ code: 'custom', message: `A imagem excede o tamanho máximo de ${LIMITE_MB} MB.` });
    return z.NEVER;
  }
  if (detectarTipoMimeImagem(conteudo) !== tipoMime) {
    ctx.addIssue({
      code: 'custom',
      message: `O conteúdo não corresponde a uma imagem ${tipoMime === 'image/png' ? 'PNG' : 'JPEG'} válida.`,
    });
    return z.NEVER;
  }

  if (textoAlternativo !== undefined && textoAlternativo !== null && typeof textoAlternativo !== 'string') {
    ctx.addIssue({ code: 'custom', message: 'O texto alternativo deve ser um texto.' });
    return z.NEVER;
  }
  const alt = typeof textoAlternativo === 'string' ? textoAlternativo.trim() : '';
  if (alt.length > TEXTO_ALTERNATIVO_IMAGEM_MAX) {
    ctx.addIssue({
      code: 'custom',
      message: `O texto alternativo deve ter no máximo ${TEXTO_ALTERNATIVO_IMAGEM_MAX} caracteres.`,
    });
    return z.NEVER;
  }

  return { conteudo, tipoMime, textoAlternativo: alt.length > 0 ? alt : null };
});
