import { criarArmazenamentoFotosPeca } from '../config/fotosStorage.js';
import type {
  ArtesaoImagensRepository,
  ImagensArtesaoRecord,
  TipoImagemArtesao,
} from '../repositories/contracts/artesaoImagens.contracts.js';
import type {
  ArmazenamentoFotosPeca,
  ProcessadorImagemPeca,
} from '../repositories/contracts/pecas.contracts.js';
import { prismaArtesaoImagensRepository } from '../repositories/prismaArtesaoImagens.repository.js';
import { FOTO_PECA_ERROR_CODES } from '../repositories/unconfiguredPecas.repository.js';
import { AppError } from '../utils/AppError.js';
import { sharpProcessadorImagemPeca } from '../utils/sharpImagemPeca.processor.js';
import type { ImagemArtesaoValidada } from '../validators/artesaoImagens.validator.js';

export const ARTESAO_IMAGEM_ERROR_CODES = {
  ARTESAO_NAO_HABILITADO: 'ARTESAO_NAO_HABILITADO',
  IMAGEM_ALTERADA_CONCORRENTEMENTE: 'IMAGEM_ARTESAO_ALTERADA_CONCORRENTEMENTE',
} as const;

export interface ImagemArtesaoDto {
  readonly url: string;
  readonly alt: string;
}

export interface ImagensArtesaoDto {
  readonly artesaoId: string;
  /** Caminho da página pública no frontend. */
  readonly paginaPublica: string;
  readonly foto: ImagemArtesaoDto | null;
  readonly capa: ImagemArtesaoDto | null;
}

export interface ArtesaoImagensService {
  obter(usuarioId: string): Promise<ImagensArtesaoDto>;
  enviar(params: {
    readonly usuarioId: string;
    readonly tipo: TipoImagemArtesao;
    readonly imagem: ImagemArtesaoValidada;
  }): Promise<ImagensArtesaoDto>;
  remover(params: { readonly usuarioId: string; readonly tipo: TipoImagemArtesao }): Promise<ImagensArtesaoDto>;
}

export interface ArtesaoImagensServiceDeps {
  readonly repository?: ArtesaoImagensRepository;
  /** Resolvido sob demanda para respeitar a configuração de Storage do ambiente. */
  readonly armazenamento?: () => ArmazenamentoFotosPeca;
  readonly processador?: ProcessadorImagemPeca;
}

/**
 * Caminho no Storage de uma imagem enviada por este fluxo (`artesaos/<artesaoId>/<uuid>.webp`).
 * URLs que não seguem o padrão (ex.: definidas manualmente no banco) nunca são apagadas.
 */
export function extrairCaminhoImagemGerenciada(url: string | null, artesaoId: string): string | null {
  if (!url) return null;
  const match = url.match(/(artesaos\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.webp)$/i);
  if (!match) return null;
  const caminho = match[1] as string;
  return caminho.toLowerCase().startsWith(`artesaos/${artesaoId.toLowerCase()}/`) ? caminho : null;
}

function montarDto(registro: ImagensArtesaoRecord): ImagensArtesaoDto {
  // Mesmo texto alternativo padrão usado pela página pública (artesao.repository.ts).
  return {
    artesaoId: registro.artesaoId,
    paginaPublica: `/artesaos/${registro.artesaoId}`,
    foto: registro.fotoUrl
      ? { url: registro.fotoUrl, alt: registro.fotoAlt ?? registro.nome }
      : null,
    capa: registro.coverUrl
      ? { url: registro.coverUrl, alt: registro.coverAlt ?? registro.atelieNome ?? registro.nome }
      : null,
  };
}

function urlAtual(registro: ImagensArtesaoRecord, tipo: TipoImagemArtesao): string | null {
  return tipo === 'foto' ? registro.fotoUrl : registro.coverUrl;
}

export function createArtesaoImagensService(deps: ArtesaoImagensServiceDeps = {}): ArtesaoImagensService {
  const repository = deps.repository ?? prismaArtesaoImagensRepository;
  const armazenamento = deps.armazenamento ?? criarArmazenamentoFotosPeca;
  const processador = deps.processador ?? sharpProcessadorImagemPeca;

  async function carregarArtesao(usuarioId: string): Promise<ImagensArtesaoRecord> {
    const registro = await repository.buscarPorUsuarioId(usuarioId);
    if (!registro) {
      throw new AppError(
        'Apenas artesãos habilitados podem gerenciar as imagens do perfil público.',
        403,
        ARTESAO_IMAGEM_ERROR_CODES.ARTESAO_NAO_HABILITADO,
      );
    }
    return registro;
  }

  async function removerDoStorageSilenciosamente(
    storage: ArmazenamentoFotosPeca,
    caminho: string | null,
  ): Promise<void> {
    if (!caminho) return;
    try {
      await storage.remover([caminho]);
    } catch {
      // Arquivo órfão não afeta o perfil; fica registrado para limpeza manual.
      console.error('❌ Falha ao remover imagem antiga do perfil do artesão:', { caminho });
    }
  }

  async function gravarOuDesfazer(params: {
    readonly registro: ImagensArtesaoRecord;
    readonly tipo: TipoImagemArtesao;
    readonly url: string | null;
    readonly alt: string | null;
    readonly storage: ArmazenamentoFotosPeca;
    readonly caminhoNovo: string | null;
  }): Promise<void> {
    const anterior = urlAtual(params.registro, params.tipo);
    const gravou = await repository
      .substituirImagem({
        artesaoId: params.registro.artesaoId,
        tipo: params.tipo,
        urlAnterior: anterior,
        url: params.url,
        alt: params.alt,
      })
      .catch(async (err: unknown) => {
        await removerDoStorageSilenciosamente(params.storage, params.caminhoNovo);
        throw err;
      });

    if (!gravou) {
      await removerDoStorageSilenciosamente(params.storage, params.caminhoNovo);
      throw new AppError(
        'A imagem foi alterada em outra sessão. Recarregue a página e tente novamente.',
        409,
        ARTESAO_IMAGEM_ERROR_CODES.IMAGEM_ALTERADA_CONCORRENTEMENTE,
      );
    }

    // Só depois de gravar: apaga do Storage a imagem substituída, se foi enviada por este fluxo.
    await removerDoStorageSilenciosamente(
      params.storage,
      extrairCaminhoImagemGerenciada(anterior, params.registro.artesaoId),
    );
  }

  return {
    async obter(usuarioId) {
      return montarDto(await carregarArtesao(usuarioId));
    },

    async enviar({ usuarioId, tipo, imagem }) {
      const registro = await carregarArtesao(usuarioId);
      const storage = armazenamento();
      const otimizada = await processador.otimizar({ conteudo: imagem.conteudo, tipoMime: imagem.tipoMime });

      let arquivo;
      try {
        arquivo = await storage.salvar({
          atelieId: registro.artesaoId,
          pasta: 'artesaos',
          conteudo: otimizada.conteudo,
          tipoMime: otimizada.tipoMime,
          extensao: otimizada.extensao,
        });
      } catch (err) {
        if (err instanceof AppError && err.code === FOTO_PECA_ERROR_CODES.ARMAZENAMENTO_INDISPONIVEL) {
          throw new AppError(
            'Não foi possível armazenar a imagem. O perfil não foi alterado.',
            err.statusCode,
            err.code,
          );
        }
        throw err;
      }

      await gravarOuDesfazer({
        registro,
        tipo,
        url: arquivo.url,
        alt: imagem.textoAlternativo,
        storage,
        caminhoNovo: arquivo.caminho,
      });

      return montarDto(await carregarArtesao(usuarioId));
    },

    async remover({ usuarioId, tipo }) {
      const registro = await carregarArtesao(usuarioId);
      if (urlAtual(registro, tipo) === null) {
        return montarDto(registro);
      }

      await gravarOuDesfazer({
        registro,
        tipo,
        url: null,
        alt: null,
        storage: armazenamento(),
        caminhoNovo: null,
      });

      return montarDto(await carregarArtesao(usuarioId));
    },
  };
}

export const artesaoImagensService = createArtesaoImagensService();
