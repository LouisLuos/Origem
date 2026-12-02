import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import type {
  DadosEnderecoComprador,
  EnderecoComprador,
  EnderecoCompradorRepository,
} from '../../src/repositories/contracts/hu11.contracts.js';
import {
  createEnderecoCompradorService,
  LIMITE_ENDERECOS_COMPRADOR,
} from '../../src/services/enderecoComprador.service.js';
import { AppError } from '../../src/utils/AppError.js';

function ordenarEnderecos(itens: EnderecoComprador[]): EnderecoComprador[] {
  return [...itens].sort((a, b) => {
    if (a.principal !== b.principal) return a.principal ? -1 : 1;
    return a.criadoEm.localeCompare(b.criadoEm);
  });
}

function repositorioStubEmMemoria(): EnderecoCompradorRepository {
  const porUsuario = new Map<string, EnderecoComprador[]>();
  const lista = (usuarioId: string) => porUsuario.get(usuarioId) ?? [];
  let seq = 0;

  return {
    async listarPorUsuario(usuarioId) {
      return ordenarEnderecos(lista(usuarioId));
    },
    async buscarPorId(usuarioId, enderecoId) {
      return lista(usuarioId).find((e) => e.id === enderecoId) ?? null;
    },
    async criarRespeitandoLimite(usuarioId, dados, limite) {
      const atuais = lista(usuarioId);
      if (atuais.length >= limite) return { status: 'LIMITE_ATINGIDO' };
      const definirPrincipal = atuais.length === 0 || dados.principal === true;
      const base = definirPrincipal
        ? atuais.map((e) => ({ ...e, principal: false }))
        : [...atuais];
      seq += 1;
      const { principal: _ignored, ...rest } = dados;
      const endereco: EnderecoComprador = {
        ...rest,
        id: randomUUID(),
        principal: definirPrincipal,
        criadoEm: new Date(Date.UTC(2026, 10, 24, 12, 0, seq)).toISOString(),
      };
      porUsuario.set(usuarioId, [...base, endereco]);
      return { status: 'CRIADO', endereco };
    },
    async atualizar(usuarioId, enderecoId, dados) {
      const atuais = lista(usuarioId);
      const atual = atuais.find((e) => e.id === enderecoId);
      if (!atual) return null;

      const { principal, ...rest } = dados;
      let proximos = atuais.map((e) => (e.id === enderecoId ? { ...e, ...rest } : e));
      if (principal === true) {
        proximos = proximos.map((e) => ({ ...e, principal: e.id === enderecoId }));
      } else if (principal === false && atual.principal && proximos.length > 1) {
        const substituto = ordenarEnderecos(proximos.filter((e) => e.id !== enderecoId))[0];
        proximos = proximos.map((e) => ({
          ...e,
          principal: substituto ? e.id === substituto.id : e.id === enderecoId,
        }));
      }
      porUsuario.set(usuarioId, proximos);
      return proximos.find((e) => e.id === enderecoId) ?? null;
    },
    async definirPrincipal(usuarioId, enderecoId) {
      const atuais = lista(usuarioId);
      if (!atuais.some((e) => e.id === enderecoId)) return null;
      const proximos = atuais.map((e) => ({ ...e, principal: e.id === enderecoId }));
      porUsuario.set(usuarioId, proximos);
      return proximos.find((e) => e.id === enderecoId) ?? null;
    },
    async remover(usuarioId, enderecoId) {
      const antes = lista(usuarioId);
      const alvo = antes.find((e) => e.id === enderecoId);
      if (!alvo) return false;
      let restantes = antes.filter((e) => e.id !== enderecoId);
      if (alvo.principal && restantes.length > 0) {
        const proximo = ordenarEnderecos(restantes)[0]!;
        restantes = restantes.map((e) => ({ ...e, principal: e.id === proximo.id }));
      }
      porUsuario.set(usuarioId, restantes);
      return true;
    },
  };
}

const endereco: DadosEnderecoComprador = {
  cep: '50030230',
  logradouro: 'Rua da Aurora',
  numero: '100',
  bairro: 'Boa Vista',
  cidade: 'Recife',
  uf: 'PE',
};

const comprador = randomUUID();
const outroComprador = randomUUID();

describe('HU-11 · serviço do livro de endereços', () => {
  it('Cenário 3: aceita até 5 endereços e recusa o sexto pedindo remoção ou edição', async () => {
    const service = createEnderecoCompradorService(repositorioStubEmMemoria());
    for (let i = 0; i < LIMITE_ENDERECOS_COMPRADOR; i += 1) {
      await service.criar(comprador, { ...endereco, numero: String(i) });
    }

    await assert.rejects(
      service.criar(comprador, endereco),
      (err: unknown) =>
        err instanceof AppError &&
        err.statusCode === 422 &&
        err.code === 'LIMITE_ENDERECOS_ATINGIDO' &&
        /remova ou edite/i.test(err.message),
    );
    assert.equal((await service.listar(comprador)).length, LIMITE_ENDERECOS_COMPRADOR);
  });

  it('o limite é por comprador', async () => {
    const service = createEnderecoCompradorService(repositorioStubEmMemoria());
    for (let i = 0; i < LIMITE_ENDERECOS_COMPRADOR; i += 1) {
      await service.criar(comprador, endereco);
    }
    await service.criar(outroComprador, endereco);
    assert.equal((await service.listar(outroComprador)).length, 1);
  });

  it('define primeiro endereço como principal, permite trocar o principal e promove próximo ao remover', async () => {
    const service = createEnderecoCompradorService(repositorioStubEmMemoria());
    const e1 = await service.criar(comprador, { ...endereco, numero: '100' });
    const e2 = await service.criar(comprador, { ...endereco, cep: '01310100', numero: '200', uf: 'SP' });

    assert.equal(e1.principal, true);
    assert.equal(e2.principal, false);

    const novoPrincipal = await service.definirPrincipal(comprador, e2.id);
    assert.equal(novoPrincipal.id, e2.id);
    assert.equal(novoPrincipal.principal, true);

    const lista = await service.listar(comprador);
    assert.equal(lista[0]?.id, e2.id);
    assert.equal(lista[0]?.principal, true);
    assert.equal(lista[1]?.id, e1.id);
    assert.equal(lista[1]?.principal, false);

    await service.remover(comprador, e2.id);
    const aposRemocao = await service.listar(comprador);
    assert.equal(aposRemocao.length, 1);
    assert.equal(aposRemocao[0]?.id, e1.id);
    assert.equal(aposRemocao[0]?.principal, true);
  });

  it('não consulta, edita, define principal nem remove endereço de outro comprador (404)', async () => {
    const service = createEnderecoCompradorService(repositorioStubEmMemoria());
    const criado = await service.criar(comprador, endereco);

    await assert.rejects(
      service.obterPorId(outroComprador, criado.id),
      (err: unknown) => err instanceof AppError && err.statusCode === 404,
    );
    await assert.rejects(
      service.atualizar(outroComprador, criado.id, { ...endereco, numero: '999' }),
      (err: unknown) => err instanceof AppError && err.statusCode === 404,
    );
    await assert.rejects(
      service.definirPrincipal(outroComprador, criado.id),
      (err: unknown) => err instanceof AppError && err.statusCode === 404,
    );
    await assert.rejects(
      service.remover(outroComprador, criado.id),
      (err: unknown) => err instanceof AppError && err.statusCode === 404,
    );
    assert.equal((await service.listar(comprador))[0]?.numero, '100');
  });

  it('edita e remove o próprio endereço', async () => {
    const service = createEnderecoCompradorService(repositorioStubEmMemoria());
    const criado = await service.criar(comprador, endereco);

    const editado = await service.atualizar(comprador, criado.id, { ...endereco, numero: '200' });
    assert.equal(editado.numero, '200');

    await service.remover(comprador, criado.id);
    assert.deepEqual(await service.listar(comprador), []);
  });
});
