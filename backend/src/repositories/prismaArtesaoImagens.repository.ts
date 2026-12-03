import { prisma } from '../config/database.js';
import type {
  ArtesaoImagensRepository,
  ImagensArtesaoRecord,
  SubstituirImagemArtesaoInput,
} from './contracts/artesaoImagens.contracts.js';

export const prismaArtesaoImagensRepository: ArtesaoImagensRepository = {
  async buscarPorUsuarioId(usuarioId: string): Promise<ImagensArtesaoRecord | null> {
    const artesao = await prisma.artesao.findFirst({
      where: { usuarioId, usuario: { status: 'ATIVO' } },
      select: {
        id: true,
        fotoUrl: true,
        fotoAlt: true,
        coverUrl: true,
        coverAlt: true,
        usuario: { select: { nome: true } },
        atelie: { select: { nomeComercial: true } },
      },
    });
    if (!artesao) return null;

    return {
      artesaoId: artesao.id,
      nome: artesao.usuario.nome,
      atelieNome: artesao.atelie?.nomeComercial ?? null,
      fotoUrl: artesao.fotoUrl,
      fotoAlt: artesao.fotoAlt,
      coverUrl: artesao.coverUrl,
      coverAlt: artesao.coverAlt,
    };
  },

  async substituirImagem(input: SubstituirImagemArtesaoInput): Promise<boolean> {
    // UPDATE condicional: só grava se a URL atual ainda for a lida antes do upload.
    const resultado =
      input.tipo === 'foto'
        ? await prisma.artesao.updateMany({
            where: { id: input.artesaoId, fotoUrl: input.urlAnterior },
            data: { fotoUrl: input.url, fotoAlt: input.alt },
          })
        : await prisma.artesao.updateMany({
            where: { id: input.artesaoId, coverUrl: input.urlAnterior },
            data: { coverUrl: input.url, coverAlt: input.alt },
          });
    return resultado.count === 1;
  },
};
