import { prisma } from '../config/database.js';
import { isUuid } from '../utils/uuid.util.js';
import type {
  DadosEnderecoComprador,
  EnderecoComprador,
  EnderecoCompradorRepository,
} from './contracts/hu11.contracts.js';

const selecaoEndereco = {
  id: true,
  cep: true,
  logradouro: true,
  numero: true,
  complemento: true,
  bairro: true,
  cidade: true,
  uf: true,
  isPadrao: true,
  criadoEm: true,
} as const;

function mapEndereco(registro: {
  id: string;
  cep: string;
  logradouro: string;
  numero: string;
  complemento: string | null;
  bairro: string;
  cidade: string;
  uf: string;
  isPadrao: boolean;
  criadoEm: Date;
}): EnderecoComprador {
  return {
    id: registro.id,
    cep: registro.cep,
    logradouro: registro.logradouro,
    numero: registro.numero,
    ...(registro.complemento ? { complemento: registro.complemento } : {}),
    bairro: registro.bairro,
    cidade: registro.cidade,
    uf: registro.uf,
    principal: registro.isPadrao,
    criadoEm: registro.criadoEm.toISOString(),
  };
}

function colunas(dados: DadosEnderecoComprador) {
  return {
    cep: dados.cep,
    logradouro: dados.logradouro,
    numero: dados.numero,
    complemento: dados.complemento ?? null,
    bairro: dados.bairro,
    cidade: dados.cidade,
    uf: dados.uf,
  };
}

/** Endereços do comprador: vinculados ao usuário e nunca a um ateliê. */
export const prismaEnderecoCompradorRepository: EnderecoCompradorRepository = {
  async listarPorUsuario(usuarioId) {
    if (!isUuid(usuarioId)) return [];
    const registros = await prisma.endereco.findMany({
      where: { usuarioId, atelieId: null },
      select: selecaoEndereco,
      orderBy: [{ isPadrao: 'desc' }, { criadoEm: 'asc' }],
    });
    return registros.map(mapEndereco);
  },

  async buscarPorId(usuarioId, enderecoId) {
    if (!isUuid(usuarioId) || !isUuid(enderecoId)) return null;
    const registro = await prisma.endereco.findFirst({
      where: { id: enderecoId, usuarioId, atelieId: null },
      select: selecaoEndereco,
    });
    return registro ? mapEndereco(registro) : null;
  },

  async criarRespeitandoLimite(usuarioId, dados, limite) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "usuarios" WHERE "id" = ${usuarioId}::uuid FOR UPDATE`;
      const total = await tx.endereco.count({ where: { usuarioId, atelieId: null } });
      if (total >= limite) return { status: 'LIMITE_ATINGIDO' as const };

      const definirComoPadrao = total === 0 || dados.principal === true;
      if (definirComoPadrao) {
        await tx.endereco.updateMany({
          where: { usuarioId, atelieId: null, isPadrao: true },
          data: { isPadrao: false },
        });
      }

      const criado = await tx.endereco.create({
        data: { ...colunas(dados), usuarioId, isPadrao: definirComoPadrao },
        select: selecaoEndereco,
      });
      return { status: 'CRIADO' as const, endereco: mapEndereco(criado) };
    });
  },

  async atualizar(usuarioId, enderecoId, dados) {
    if (!isUuid(usuarioId) || !isUuid(enderecoId)) return null;
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "usuarios" WHERE "id" = ${usuarioId}::uuid FOR UPDATE`;
      const atual = await tx.endereco.findFirst({
        where: { id: enderecoId, usuarioId, atelieId: null },
        select: selecaoEndereco,
      });
      if (!atual) return null;

      let proximoPadrao = atual.isPadrao;
      if (dados.principal === true && !atual.isPadrao) {
        await tx.endereco.updateMany({
          where: { usuarioId, atelieId: null, isPadrao: true },
          data: { isPadrao: false },
        });
        proximoPadrao = true;
      } else if (dados.principal === false && atual.isPadrao) {
        const substituto = await tx.endereco.findFirst({
          where: { usuarioId, atelieId: null, id: { not: enderecoId } },
          orderBy: { criadoEm: 'asc' },
          select: { id: true },
        });
        if (substituto) {
          proximoPadrao = false;
          await tx.endereco.update({
            where: { id: enderecoId },
            data: { ...colunas(dados), isPadrao: false },
          });
          await tx.endereco.update({
            where: { id: substituto.id },
            data: { isPadrao: true },
          });
          const atualizadoComSubstituto = await tx.endereco.findUnique({
            where: { id: enderecoId },
            select: selecaoEndereco,
          });
          return atualizadoComSubstituto ? mapEndereco(atualizadoComSubstituto) : null;
        }
        // Único endereço salvo permanece principal
        proximoPadrao = true;
      }

      const atualizado = await tx.endereco.update({
        where: { id: enderecoId },
        data: { ...colunas(dados), isPadrao: proximoPadrao },
        select: selecaoEndereco,
      });
      return mapEndereco(atualizado);
    });
  },

  async definirPrincipal(usuarioId, enderecoId) {
    if (!isUuid(usuarioId) || !isUuid(enderecoId)) return null;
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "usuarios" WHERE "id" = ${usuarioId}::uuid FOR UPDATE`;
      const alvo = await tx.endereco.findFirst({
        where: { id: enderecoId, usuarioId, atelieId: null },
        select: { id: true },
      });
      if (!alvo) return null;

      await tx.endereco.updateMany({
        where: { usuarioId, atelieId: null, isPadrao: true, id: { not: enderecoId } },
        data: { isPadrao: false },
      });
      const atualizado = await tx.endereco.update({
        where: { id: enderecoId },
        data: { isPadrao: true },
        select: selecaoEndereco,
      });
      return mapEndereco(atualizado);
    });
  },

  async remover(usuarioId, enderecoId) {
    if (!isUuid(usuarioId) || !isUuid(enderecoId)) return false;
    // Pedidos guardam `endereco_entrega_snapshot`; a FK é ON DELETE SET NULL, então o histórico permanece.
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "usuarios" WHERE "id" = ${usuarioId}::uuid FOR UPDATE`;
      const alvo = await tx.endereco.findFirst({
        where: { id: enderecoId, usuarioId, atelieId: null },
        select: { id: true, isPadrao: true },
      });
      if (!alvo) return false;

      await tx.endereco.delete({ where: { id: enderecoId } });

      if (alvo.isPadrao) {
        const proximo = await tx.endereco.findFirst({
          where: { usuarioId, atelieId: null },
          orderBy: { criadoEm: 'asc' },
          select: { id: true },
        });
        if (proximo) {
          await tx.endereco.update({
            where: { id: proximo.id },
            data: { isPadrao: true },
          });
        }
      }

      return true;
    });
  },
};
