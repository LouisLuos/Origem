import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import type { Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import sharp from 'sharp';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import type {
  AuthIdentityProvider,
  AuthRequestCredentials,
  AuthVerificationResult,
} from '../../src/repositories/contracts/auth.contracts.js';
import type {
  ArtesaoImagensRepository,
  ImagensArtesaoRecord,
  SubstituirImagemArtesaoInput,
} from '../../src/repositories/contracts/artesaoImagens.contracts.js';
import type {
  ArmazenamentoFotosPeca,
  ProcessadorImagemPeca,
} from '../../src/repositories/contracts/pecas.contracts.js';
import { createLocalDiskArmazenamentoFotosPeca } from '../../src/repositories/localDiskFotosPeca.storage.js';
import { ARTESAO_IMAGENS_ROUTE_PATH, createArtesaoRoutes } from '../../src/routes/artesao.routes.js';
import { pecaJsonBodyParser } from '../../src/routes/peca.routes.js';
import {
  createArtesaoImagensService,
  extrairCaminhoImagemGerenciada,
} from '../../src/services/artesaoImagens.service.js';
import { AppError } from '../../src/utils/AppError.js';
import { sharpProcessadorImagemPeca } from '../../src/utils/sharpImagemPeca.processor.js';

const USUARIO_ARTESAO = randomUUID();
const USUARIO_COMPRADOR = randomUUID();
const ARTESAO_ID = randomUUID();
const OUTRO_ARTESAO_ID = randomUUID();

let pngBase64 = '';
let jpegBase64 = '';

before(async () => {
  const png = await sharp({
    create: { width: 32, height: 24, channels: 3, background: { r: 180, g: 90, b: 40 } },
  })
    .png()
    .toBuffer();
  const jpeg = await sharp({
    create: { width: 40, height: 20, channels: 3, background: { r: 30, g: 60, b: 90 } },
  })
    .jpeg()
    .toBuffer();
  pngBase64 = png.toString('base64');
  jpegBase64 = jpeg.toString('base64');
});

class InMemoryArtesaoImagensRepo implements ArtesaoImagensRepository {
  registro: ImagensArtesaoRecord = {
    artesaoId: ARTESAO_ID,
    nome: 'Mestra Ana',
    atelieNome: 'Ateliê do Barro',
    fotoUrl: null,
    fotoAlt: null,
    coverUrl: null,
    coverAlt: null,
  };
  /** Simula outra sessão gravando entre a leitura e o UPDATE condicional. */
  forcarConflito = false;
  falharGravacao = false;

  async buscarPorUsuarioId(usuarioId: string) {
    return usuarioId === USUARIO_ARTESAO ? this.registro : null;
  }

  async substituirImagem(input: SubstituirImagemArtesaoInput) {
    if (this.falharGravacao) throw new Error('banco indisponível');
    const atual = input.tipo === 'foto' ? this.registro.fotoUrl : this.registro.coverUrl;
    if (this.forcarConflito || atual !== input.urlAnterior) return false;
    this.registro =
      input.tipo === 'foto'
        ? { ...this.registro, fotoUrl: input.url, fotoAlt: input.alt }
        : { ...this.registro, coverUrl: input.url, coverAlt: input.alt };
    return true;
  }
}

class StorageEspiao implements ArmazenamentoFotosPeca {
  salvos: Array<{ atelieId: string; pasta?: string; extensao: string }> = [];
  removidos: string[] = [];
  falharSalvar = false;

  async salvar(arquivo: { atelieId: string; pasta?: 'atelies' | 'artesaos'; extensao: string }) {
    if (this.falharSalvar) {
      throw new AppError('Não foi possível armazenar as fotos da peça.', 502, 'ARMAZENAMENTO_FOTOS_INDISPONIVEL');
    }
    this.salvos.push(arquivo);
    const caminho = `${arquivo.pasta ?? 'atelies'}/${arquivo.atelieId}/${randomUUID()}.${arquivo.extensao}`;
    return { url: `https://cdn.origem.test/fotos/${caminho}`, caminho };
  }

  async remover(caminhos: readonly string[]) {
    this.removidos.push(...caminhos);
  }
}

const processadorFake: ProcessadorImagemPeca = {
  async otimizar({ conteudo }) {
    return { conteudo, tipoMime: 'image/webp', extensao: 'webp' };
  },
};

function imagemValidada(textoAlternativo: string | null = null) {
  return {
    conteudo: Buffer.from(pngBase64, 'base64'),
    tipoMime: 'image/png' as const,
    textoAlternativo,
  };
}

function novoCenario() {
  const repo = new InMemoryArtesaoImagensRepo();
  const storage = new StorageEspiao();
  const service = createArtesaoImagensService({
    repository: repo,
    armazenamento: () => storage,
    processador: processadorFake,
  });
  return { repo, storage, service };
}

describe('HU-08 / T-MES-03 — Imagens do perfil público do artesão (service)', () => {
  it('envia a foto na pasta artesaos/<id>, grava URL e alt e devolve o DTO', async () => {
    const { repo, storage, service } = novoCenario();

    const dto = await service.enviar({
      usuarioId: USUARIO_ARTESAO,
      tipo: 'foto',
      imagem: imagemValidada('Retrato da Mestra Ana'),
    });

    assert.equal(storage.salvos.length, 1);
    assert.equal(storage.salvos[0]?.pasta, 'artesaos');
    assert.equal(storage.salvos[0]?.atelieId, ARTESAO_ID);
    assert.match(repo.registro.fotoUrl ?? '', new RegExp(`/artesaos/${ARTESAO_ID}/[0-9a-f-]{36}\\.webp$`));
    assert.deepEqual(dto.foto, { url: repo.registro.fotoUrl, alt: 'Retrato da Mestra Ana' });
    assert.equal(dto.capa, null);
    assert.equal(dto.paginaPublica, `/artesaos/${ARTESAO_ID}`);
  });

  it('usa o nome do artesão e do ateliê como texto alternativo padrão', async () => {
    const { service } = novoCenario();
    await service.enviar({ usuarioId: USUARIO_ARTESAO, tipo: 'foto', imagem: imagemValidada() });
    const dto = await service.enviar({ usuarioId: USUARIO_ARTESAO, tipo: 'capa', imagem: imagemValidada() });
    assert.equal(dto.foto?.alt, 'Mestra Ana');
    assert.equal(dto.capa?.alt, 'Ateliê do Barro');
  });

  it('ao substituir, apaga do Storage só a imagem anterior enviada por este fluxo', async () => {
    const { repo, storage, service } = novoCenario();
    await service.enviar({ usuarioId: USUARIO_ARTESAO, tipo: 'capa', imagem: imagemValidada() });
    const caminhoAnterior = extrairCaminhoImagemGerenciada(repo.registro.coverUrl, ARTESAO_ID);
    assert.ok(caminhoAnterior);

    await service.enviar({ usuarioId: USUARIO_ARTESAO, tipo: 'capa', imagem: imagemValidada() });
    assert.deepEqual(storage.removidos, [caminhoAnterior]);

    // URL definida manualmente (fora do padrão gerenciado) nunca é apagada.
    repo.registro = { ...repo.registro, fotoUrl: 'https://picsum.photos/seed/x/400/400' };
    await service.enviar({ usuarioId: USUARIO_ARTESAO, tipo: 'foto', imagem: imagemValidada() });
    assert.deepEqual(storage.removidos, [caminhoAnterior]);
  });

  it('não reconhece como gerenciado o caminho de outro artesão', () => {
    const url = `https://cdn.origem.test/artesaos/${OUTRO_ARTESAO_ID}/${randomUUID()}.webp`;
    assert.equal(extrairCaminhoImagemGerenciada(url, ARTESAO_ID), null);
    assert.ok(extrairCaminhoImagemGerenciada(url, OUTRO_ARTESAO_ID));
  });

  it('devolve 409 e apaga o arquivo novo quando outra sessão trocou a imagem', async () => {
    const { repo, storage, service } = novoCenario();
    repo.forcarConflito = true;

    await assert.rejects(
      service.enviar({ usuarioId: USUARIO_ARTESAO, tipo: 'foto', imagem: imagemValidada() }),
      (err: unknown) => err instanceof AppError && err.statusCode === 409,
    );
    assert.equal(storage.removidos.length, 1);
    assert.match(storage.removidos[0] ?? '', new RegExp(`^artesaos/${ARTESAO_ID}/`));
    assert.equal(repo.registro.fotoUrl, null);
  });

  it('apaga o arquivo novo quando a gravação no banco falha', async () => {
    const { repo, storage, service } = novoCenario();
    repo.falharGravacao = true;

    await assert.rejects(
      service.enviar({ usuarioId: USUARIO_ARTESAO, tipo: 'foto', imagem: imagemValidada() }),
      /banco indisponível/,
    );
    assert.equal(storage.removidos.length, 1);
  });

  it('não altera o perfil quando o Storage falha e usa mensagem própria do perfil', async () => {
    const { repo, storage, service } = novoCenario();
    storage.falharSalvar = true;

    await assert.rejects(
      service.enviar({ usuarioId: USUARIO_ARTESAO, tipo: 'foto', imagem: imagemValidada() }),
      (err: unknown) =>
        err instanceof AppError && err.statusCode === 502 && /perfil não foi alterado/.test(err.message),
    );
    assert.equal(repo.registro.fotoUrl, null);
  });

  it('remove a imagem (e o arquivo gerenciado) e é idempotente sem imagem', async () => {
    const { repo, storage, service } = novoCenario();
    await service.enviar({ usuarioId: USUARIO_ARTESAO, tipo: 'foto', imagem: imagemValidada('Retrato') });
    const caminho = extrairCaminhoImagemGerenciada(repo.registro.fotoUrl, ARTESAO_ID);

    const dto = await service.remover({ usuarioId: USUARIO_ARTESAO, tipo: 'foto' });
    assert.equal(dto.foto, null);
    assert.equal(repo.registro.fotoAlt, null);
    assert.deepEqual(storage.removidos, [caminho]);

    const novamente = await service.remover({ usuarioId: USUARIO_ARTESAO, tipo: 'foto' });
    assert.equal(novamente.foto, null);
    assert.equal(storage.removidos.length, 1);
  });

  it('recusa com 403 usuário que não é artesão habilitado', async () => {
    const { service } = novoCenario();
    await assert.rejects(
      service.obter(USUARIO_COMPRADOR),
      (err: unknown) =>
        err instanceof AppError && err.statusCode === 403 && err.code === 'ARTESAO_NAO_HABILITADO',
    );
  });
});

describe('HU-08 — Processamento real (sharp) e armazenamento real em disco local', () => {
  let diretorio = '';

  before(async () => {
    diretorio = await mkdtemp(path.join(os.tmpdir(), 'origem-hu08-'));
  });

  after(async () => {
    await rm(diretorio, { recursive: true, force: true });
  });

  it('converte para WebP, grava em artesaos/<id>/ e apaga a imagem substituída', async () => {
    const repo = new InMemoryArtesaoImagensRepo();
    const storage = createLocalDiskArmazenamentoFotosPeca({
      diretorio,
      urlPublicaBase: 'http://localhost:3001',
    });
    const service = createArtesaoImagensService({
      repository: repo,
      armazenamento: () => storage,
      processador: sharpProcessadorImagemPeca,
    });

    await service.enviar({
      usuarioId: USUARIO_ARTESAO,
      tipo: 'foto',
      imagem: { conteudo: Buffer.from(jpegBase64, 'base64'), tipoMime: 'image/jpeg', textoAlternativo: null },
    });
    const primeiraUrl = repo.registro.fotoUrl ?? '';
    assert.match(
      primeiraUrl,
      new RegExp(`^http://localhost:3001/uploads/fotos-pecas/artesaos/${ARTESAO_ID}/[0-9a-f-]{36}\\.webp$`),
    );

    const pasta = path.join(diretorio, 'artesaos', ARTESAO_ID);
    const [arquivo] = await readdir(pasta);
    assert.ok(arquivo?.endsWith('.webp'));
    const metadados = await sharp(path.join(pasta, arquivo as string)).metadata();
    assert.equal(metadados.format, 'webp');

    await service.enviar({ usuarioId: USUARIO_ARTESAO, tipo: 'foto', imagem: imagemValidada() });
    const restantes = await readdir(pasta);
    assert.equal(restantes.length, 1);
    assert.notEqual(restantes[0], arquivo);
    await assert.rejects(stat(path.join(pasta, arquivo as string)), { code: 'ENOENT' });
  });

  it('mantém a pasta atelies/ como padrão para fotos de peças', async () => {
    const storage = createLocalDiskArmazenamentoFotosPeca({ diretorio, urlPublicaBase: 'http://localhost:3001' });
    const atelieId = randomUUID();
    const salvo = await storage.salvar({
      atelieId,
      conteudo: Buffer.from('x'),
      tipoMime: 'image/webp',
      extensao: 'webp',
    });
    assert.match(salvo.caminho, new RegExp(`^atelies/${atelieId}/`));
  });
});

const TOKENS: Record<string, string> = {
  'token-artesao': USUARIO_ARTESAO,
  'token-comprador': USUARIO_COMPRADOR,
};

const fakeAuthProvider: AuthIdentityProvider = {
  async verify(credentials: AuthRequestCredentials): Promise<AuthVerificationResult> {
    const userId = TOKENS[credentials.bearerToken ?? ''];
    return userId
      ? { status: 'AUTHENTICATED', identity: { userId } }
      : { status: 'UNAUTHENTICATED', reason: 'Token inválido' };
  },
};

describe('HU-08 — Rotas /api/v1/artesaos/me/imagens', () => {
  let server: Server;
  let baseUrl = '';
  const cenario = novoCenario();

  before(async () => {
    const app = express();
    app.use(`/api/v1${ARTESAO_IMAGENS_ROUTE_PATH}`, pecaJsonBodyParser);
    app.use(express.json());
    app.use(
      '/api/v1/artesaos',
      createArtesaoRoutes({ authProvider: fakeAuthProvider, artesaoImagensService: cenario.service }),
    );
    app.use(errorHandler);
    server = await new Promise((resolve) => {
      const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Endereço inválido');
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1/artesaos/me/imagens`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  function chamar(metodo: string, sufixo: string, token?: string, corpo?: unknown) {
    return fetch(`${baseUrl}${sufixo}`, {
      method: metodo,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(corpo !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(corpo !== undefined ? { body: JSON.stringify(corpo) } : {}),
    });
  }

  it('exige autenticação (401) e perfil de artesão (403)', async () => {
    assert.equal((await chamar('GET', '')).status, 401);
    assert.equal((await chamar('GET', '', 'token-comprador')).status, 403);
  });

  it('GET /me/imagens não é capturado pela rota pública /:id', async () => {
    const res = await chamar('GET', '', 'token-artesao');
    assert.equal(res.status, 200);
    const body = (await res.json()) as { dados: { artesaoId: string; foto: unknown } };
    assert.equal(body.dados.artesaoId, ARTESAO_ID);
    assert.equal(body.dados.foto, null);
  });

  it('valida tipo da imagem, formato real e texto alternativo (400)', async () => {
    const valido = { tipoMime: 'image/png', conteudoBase64: pngBase64 };
    assert.equal((await chamar('PUT', '/avatar', 'token-artesao', valido)).status, 400);
    assert.equal(
      (await chamar('PUT', '/foto', 'token-artesao', { tipoMime: 'image/jpeg', conteudoBase64: pngBase64 })).status,
      400,
    );
    assert.equal(
      (await chamar('PUT', '/foto', 'token-artesao', { tipoMime: 'image/gif', conteudoBase64: pngBase64 })).status,
      400,
    );
    assert.equal(
      (await chamar('PUT', '/foto', 'token-artesao', { ...valido, textoAlternativo: 'x'.repeat(201) })).status,
      400,
    );
  });

  it('envia e remove a capa (200)', async () => {
    const resEnvio = await chamar('PUT', '/capa', 'token-artesao', {
      tipoMime: 'image/png',
      conteudoBase64: pngBase64,
      textoAlternativo: 'Fachada do ateliê',
    });
    assert.equal(resEnvio.status, 200);
    const envio = (await resEnvio.json()) as { dados: { capa: { url: string; alt: string } | null } };
    assert.equal(envio.dados.capa?.alt, 'Fachada do ateliê');

    const resRemocao = await chamar('DELETE', '/capa', 'token-artesao');
    assert.equal(resRemocao.status, 200);
    const remocao = (await resRemocao.json()) as { dados: { capa: unknown } };
    assert.equal(remocao.dados.capa, null);
  });
});
