import type {
  ArmazenamentoFotosPeca,
  ArquivoArmazenado,
  PecaPersistida,
  PecaRepository,
  ProcessadorImagemPeca,
} from '../repositories/contracts/pecas.contracts.js';
import {
  FOTO_PECA_ERROR_CODES,
  unconfiguredArmazenamentoFotosPeca,
  unconfiguredPecaRepository,
  unconfiguredProcessadorImagemPeca,
} from '../repositories/unconfiguredPecas.repository.js';
import {
  PECA_DADOS_INVALIDOS_CODE,
  type AtualizarEstoquePecaDados,
  type AtualizarPecaDados,
  type CriarPecaDados,
  type FotoPecaValidada,
} from '../validators/peca.validator.js';
import { AppError } from '../utils/AppError.js';
import { invalidarCacheCatalogoSilenciosamente, type CatalogCache } from '../cache/catalogCache.js';
import { criarArmazenamentoFotosPeca } from '../config/fotosStorage.js';
import { prismaPecaRepository } from '../repositories/prismaPeca.repository.js';
import { sharpProcessadorImagemPeca } from '../utils/sharpImagemPeca.processor.js';

export interface PecaServiceDeps {
  readonly repository?: PecaRepository;
  readonly processadorImagem?: ProcessadorImagemPeca;
  readonly armazenamento?: ArmazenamentoFotosPeca;
  readonly cache?: Pick<CatalogCache, 'invalidate'>;
}

export interface PecaService {
  /** Publica uma peça validada no ateliê informado. */
  criar(atelieId: string, dados: CriarPecaDados): Promise<PecaPersistida>;
  /** Lista as peças cadastradas no ateliê com saldo atualizado de estoque. */
  listarPorAtelie(atelieId: string): Promise<PecaPersistida[]>;
  /** Ajusta o estoque de uma peça pertencente ao ateliê (absoluto ou incremental). */
  atualizarEstoque(
    atelieId: string,
    pecaId: string,
    dados: AtualizarEstoquePecaDados,
  ): Promise<PecaPersistida>;
  /** Edita título, descrição, tipologia, preço, cubagem e fragilidade de uma peça do ateliê. */
  atualizarDados(atelieId: string, pecaId: string, dados: AtualizarPecaDados): Promise<PecaPersistida>;
}

/**
 * Regras de negócio da publicação de peças:
 * 1. Otimiza todas as fotos antes de qualquer gravação (nenhum efeito colateral em caso de falha).
 * 2. Armazena as fotos otimizadas; se uma falhar, remove as já armazenadas.
 * 3. Persiste a peça com status `DISPONIVEL` e as URLs das fotos, marcando a foto principal.
 *    Se a persistência falhar, remove as fotos armazenadas (compensação).
 */
export function createPecaService(deps?: PecaServiceDeps): PecaService {
  const repository = deps?.repository ?? unconfiguredPecaRepository;
  const processadorImagem = deps?.processadorImagem ?? unconfiguredProcessadorImagemPeca;
  const armazenamento = deps?.armazenamento ?? unconfiguredArmazenamentoFotosPeca;

  async function removerSemPropagar(arquivos: readonly ArquivoArmazenado[]): Promise<void> {
    if (arquivos.length === 0) return;
    try {
      await armazenamento.remover(arquivos.map((arquivo) => arquivo.caminho));
    } catch (err) {
      // A falha original é a relevante para o cliente; a limpeza órfã fica registrada para reprocessamento.
      console.error('⚠️ Falha ao remover fotos órfãs após erro na publicação da peça:', {
        quantidade: arquivos.length,
        erro: err instanceof Error ? err.message : typeof err,
      });
    }
  }

  /** Otimiza todas as fotos antes de gravar qualquer uma; se um upload falhar, remove os anteriores. */
  async function otimizarEArmazenar(
    atelieId: string,
    fotos: readonly FotoPecaValidada[],
  ): Promise<ArquivoArmazenado[]> {
    const otimizadas = [];
    for (const foto of fotos) {
      otimizadas.push(await processadorImagem.otimizar({ conteudo: foto.conteudo, tipoMime: foto.tipoMime }));
    }

    const armazenadas: ArquivoArmazenado[] = [];
    try {
      for (const imagem of otimizadas) {
        armazenadas.push(
          await armazenamento.salvar({
            atelieId,
            conteudo: imagem.conteudo,
            tipoMime: imagem.tipoMime,
            extensao: imagem.extensao,
          }),
        );
      }
    } catch (err) {
      await removerSemPropagar(armazenadas);
      throw err;
    }
    return armazenadas;
  }

  return {
    async criar(atelieId, dados) {
      const armazenadas = await otimizarEArmazenar(atelieId, dados.fotos);

      try {
        const criada = await repository.criarComFotos({
          atelieId,
          titulo: dados.titulo,
          descricao: dados.descricao,
          tipologia: dados.tipologia,
          preco: dados.preco,
          pesoGramas: dados.pesoGramas,
          comprimentoCm: dados.comprimentoCm,
          larguraCm: dados.larguraCm,
          alturaCm: dados.alturaCm,
          isFragil: dados.isFragil,
          quantidadeEstoque: dados.quantidadeEstoque,
          status: 'DISPONIVEL',
          fotos: armazenadas.map((arquivo, index) => ({
            url: arquivo.url,
            caminhoArmazenamento: arquivo.caminho,
            isPrincipal: index === dados.indiceFotoPrincipal,
          })),
        });
        await invalidarCacheCatalogoSilenciosamente(deps?.cache);
        return criada;
      } catch (err) {
        await removerSemPropagar(armazenadas);
        throw err;
      }
    },

    async listarPorAtelie(atelieId) {
      if (!repository.listarPorAtelie) {
        throw new AppError(
          "Persistência indisponível para 'PecaRepository.listarPorAtelie'.",
          503,
          FOTO_PECA_ERROR_CODES.PERSISTENCIA_INDISPONIVEL,
        );
      }
      return repository.listarPorAtelie(atelieId);
    },

    async atualizarEstoque(atelieId, pecaId, dados) {
      if (!repository.atualizarEstoque) {
        throw new AppError(
          "Persistência indisponível para 'PecaRepository.atualizarEstoque'.",
          503,
          FOTO_PECA_ERROR_CODES.PERSISTENCIA_INDISPONIVEL,
        );
      }
      const atualizada = await repository.atualizarEstoque(
        dados.modo === 'ABSOLUTO'
          ? { atelieId, pecaId, modo: 'ABSOLUTO', quantidadeEstoque: dados.quantidadeEstoque }
          : { atelieId, pecaId, modo: 'DELTA', delta: dados.delta },
      );
      if (!atualizada) {
        throw new AppError('Peça não encontrada neste ateliê.', 404);
      }
      await invalidarCacheCatalogoSilenciosamente(deps?.cache);
      return atualizada;
    },

    async atualizarDados(atelieId, pecaId, dados) {
      if (!repository.atualizarDados || (dados.fotos && !repository.listarFotos)) {
        throw new AppError(
          "Persistência indisponível para 'PecaRepository.atualizarDados'.",
          503,
          FOTO_PECA_ERROR_CODES.PERSISTENCIA_INDISPONIVEL,
        );
      }
      const { fotos, indiceFotoPrincipal, ...campos } = dados;
      const naoEncontrada = () => new AppError('Peça não encontrada neste ateliê.', 404);

      if (!fotos) {
        const atualizada = await repository.atualizarDados({ atelieId, pecaId, ...campos });
        if (!atualizada) throw naoEncontrada();
        await invalidarCacheCatalogoSilenciosamente(deps?.cache);
        return atualizada;
      }

      const atuais = await repository.listarFotos!(atelieId, pecaId);
      if (!atuais) throw naoEncontrada();
      const atuaisPorId = new Map(atuais.map((foto) => [foto.id, foto]));
      for (const foto of fotos) {
        if (foto.tipo === 'EXISTENTE' && !atuaisPorId.has(foto.id)) {
          throw new AppError('Uma das fotos mantidas não pertence a esta peça.', 422, PECA_DADOS_INVALIDOS_CODE);
        }
      }

      const novas = await otimizarEArmazenar(
        atelieId,
        fotos.flatMap((foto) => (foto.tipo === 'NOVA' ? [foto.foto] : [])),
      );

      let proximaNova = 0;
      const listaFinal = fotos.map((foto, index) => {
        const arquivo =
          foto.tipo === 'EXISTENTE'
            ? { url: atuaisPorId.get(foto.id)!.url, caminho: atuaisPorId.get(foto.id)!.caminhoArmazenamento }
            : novas[proximaNova++]!;
        return { url: arquivo.url, caminhoArmazenamento: arquivo.caminho, isPrincipal: index === indiceFotoPrincipal };
      });

      let atualizada: PecaPersistida | null;
      try {
        atualizada = await repository.atualizarDados({ atelieId, pecaId, ...campos, fotos: listaFinal });
      } catch (err) {
        await removerSemPropagar(novas);
        throw err;
      }
      if (!atualizada) {
        await removerSemPropagar(novas);
        throw naoEncontrada();
      }

      // Só depois de gravar: apaga do Storage os arquivos das fotos que saíram da peça.
      const mantidas = new Set(fotos.flatMap((foto) => (foto.tipo === 'EXISTENTE' ? [foto.id] : [])));
      await removerSemPropagar(
        atuais
          .filter((foto) => !mantidas.has(foto.id))
          .map((foto) => ({ url: foto.url, caminho: foto.caminhoArmazenamento })),
      );
      await invalidarCacheCatalogoSilenciosamente(deps?.cache);
      return atualizada;
    },
  };
}

/**
 * Instância de produção: Prisma/PostgreSQL, otimização com sharp e o armazenamento selecionado
 * em `config/fotosStorage.ts` (Supabase Storage, disco local ou fail-closed 503).
 */
export const pecaService: PecaService = createPecaService({
  repository: prismaPecaRepository,
  processadorImagem: sharpProcessadorImagemPeca,
  armazenamento: criarArmazenamentoFotosPeca(),
});
