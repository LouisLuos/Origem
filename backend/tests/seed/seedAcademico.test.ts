import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  executarSeedAcademico,
  SEED_ATELIES,
  SEED_COMPRADOR,
  type SeedPersistenceClient,
} from '../../prisma/seed.js';

function createInMemorySeedStore() {
  const usuarios = new Map<string, { id: string; email: string; nome: string }>();
  const papeis = new Set<string>();
  const artesaos = new Map<string, { id: string; usuarioId: string }>();
  const atelies = new Map<string, { id: string; artesaoId: string; poloCultural: string }>();
  const enderecosAtelie = new Map<string, { cep: string; uf: string }>();
  const pecas = new Map<string, { id: string; atelieId: string; tipologia: string; stock: number; fotos: number }>();
  const enderecosComprador = new Map<string, { id: string; usuarioId: string; isPadrao: boolean }>();

  // Registro pré-existente para comprovar comportamento estritamente não destrutivo
  usuarios.set('existente@origem.test', {
    id: '99999999-9999-4999-8999-999999999999',
    email: 'existente@origem.test',
    nome: 'Usuário Pré-Existente',
  });

  const client: SeedPersistenceClient = {
    async upsertUsuario(input) {
      const existente = usuarios.get(input.email);
      if (existente) {
        usuarios.set(input.email, { ...existente, nome: input.nome });
        return { id: existente.id };
      }
      usuarios.set(input.email, { id: input.id, email: input.email, nome: input.nome });
      return { id: input.id };
    },
    async garantirPapel(usuarioId, papel) {
      papeis.add(`${usuarioId}:${papel}`);
    },
    async upsertArtesao(input) {
      artesaos.set(input.usuarioId, { id: input.id, usuarioId: input.usuarioId });
      return { id: input.id };
    },
    async upsertAtelie(input) {
      atelies.set(input.artesaoId, {
        id: input.id,
        artesaoId: input.artesaoId,
        poloCultural: input.poloCultural,
      });
      return { id: input.id };
    },
    async upsertEnderecoAtelie(atelieId, endereco) {
      enderecosAtelie.set(atelieId, { cep: endereco.cep, uf: endereco.uf });
    },
    async upsertPecaComFotos(atelieId, peca) {
      const jaExiste = pecas.has(peca.id);
      pecas.set(peca.id, {
        id: peca.id,
        atelieId,
        tipologia: peca.tipologia,
        stock: peca.quantidadeEstoque,
        fotos: peca.fotos.length,
      });
      return { id: peca.id, criada: !jaExiste };
    },
    async upsertEnderecoComprador(usuarioId, endereco) {
      enderecosComprador.set(endereco.id, {
        id: endereco.id,
        usuarioId,
        isPadrao: endereco.isPadrao,
      });
    },
  };

  return {
    client,
    usuarios,
    papeis,
    artesaos,
    atelies,
    enderecosAtelie,
    pecas,
    enderecosComprador,
  };
}

describe('Seed Acadêmico Mínimo — Idempotência, proteção de produção e compatibilidade multi-origem', () => {
  it('bloqueia execução quando NODE_ENV=production', async () => {
    const store = createInMemorySeedStore();
    await assert.rejects(
      () =>
        executarSeedAcademico({
          nodeEnv: 'production',
          client: store.client,
          hashSenha: async () => 'hash-fake',
        }),
      /bloqueado em produção/i,
    );
    assert.equal(store.atelies.size, 0);
  });

  it('popula 2 ateliês, peças com estoque/fotos, artesãos, comprador e endereços de forma idempotente e não destrutiva', async () => {
    const store = createInMemorySeedStore();
    const opts = {
      nodeEnv: 'development',
      client: store.client,
      hashSenha: async () => '$2b$12$fakehash',
    };

    const r1 = await executarSeedAcademico(opts);
    const r2 = await executarSeedAcademico(opts);

    // Idempotência: segunda execução mantém exatamente os mesmos totais sem duplicar
    assert.deepEqual(r1, r2);
    assert.equal(r1.artesaos, 2);
    assert.equal(r1.atelies, 2);
    assert.equal(r1.pecas, 6);
    assert.equal(r1.compradorEmail, SEED_COMPRADOR.email);
    assert.equal(r1.enderecosComprador, 2);

    // Não destrutivo: preserva usuário pré-existente
    assert.ok(store.usuarios.has('existente@origem.test'));
    assert.equal(store.usuarios.size, 4); // 1 pré-existente + 2 artesãos + 1 comprador
    assert.equal(store.atelies.size, 2);
    assert.equal(store.pecas.size, 6);

    // Compatibilidade multi-origem e recomendação
    const atelieIdsDasPecas = new Set([...store.pecas.values()].map((p) => p.atelieId));
    assert.equal(atelieIdsDasPecas.size, 2);
    assert.ok([...store.pecas.values()].every((p) => p.stock > 0 && p.fotos >= 1));
    assert.ok([...store.enderecosAtelie.values()].every((e) => e.uf === 'PE' && e.cep.length === 8));
    assert.ok(SEED_ATELIES.every((a) => a.pecas.every((p) => p.pesoGramas >= 50)));
  });
});
