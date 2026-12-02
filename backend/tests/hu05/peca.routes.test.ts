import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { describe, it } from 'node:test';
import express, { type NextFunction, type Request, type Response } from 'express';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import type { AuthIdentityProvider } from '../../src/repositories/contracts/auth.contracts.js';
import type {
  AtelieAutorizacaoRepository,
  RelacionamentoUsuarioAtelie,
} from '../../src/repositories/contracts/hu03.contracts.js';
import type { PecaRepository } from '../../src/repositories/contracts/pecas.contracts.js';
import { unconfiguredAtelieAutorizacaoRepository } from '../../src/repositories/unconfiguredHu03.repository.js';
import { PECAS_ROUTE_PATH, createPecaRoutes, pecaJsonBodyParser } from '../../src/routes/peca.routes.js';
import { createPecaService } from '../../src/services/peca.service.js';
import type { SecurityAuditService } from '../../src/utils/securityAudit.util.js';
import { MENSAGEM_PESO_MINIMO } from '../../src/validators/peca.validator.js';
import { FOTO_PNG, corpoPecaValido } from './fixtures.js';

/**
 * Vínculos simulados (uso exclusivo em teste):
 * - titular: titular do atelie-a (ATIVO)
 * - curador: curador do atelie-a (ATIVO) e do atelie-s (SUSPENSO)
 * - comprador: sem vínculo
 */
const VINCULOS: Record<string, RelacionamentoUsuarioAtelie[]> = {
  titular: [{ atelieId: 'atelie-a', statusAtelie: 'ATIVO', ehTitular: true, ehCuradorVinculado: false }],
  curador: [
    { atelieId: 'atelie-a', statusAtelie: 'ATIVO', ehTitular: false, ehCuradorVinculado: true },
    { atelieId: 'atelie-s', statusAtelie: 'SUSPENSO', ehTitular: false, ehCuradorVinculado: true },
  ],
  comprador: [],
};

const authProvider: AuthIdentityProvider = {
  async verify({ bearerToken }) {
    const userId = bearerToken?.startsWith('tok:') ? bearerToken.slice(4) : undefined;
    return userId && userId in VINCULOS
      ? { status: 'AUTHENTICATED', identity: { userId } }
      : { status: 'UNAUTHENTICATED', reason: 'Credencial inválida.' };
  },
};

const autorizacaoRepository: AtelieAutorizacaoRepository = {
  async findRelacionamentoUsuarioAtelie(usuarioId, atelieId) {
    return VINCULOS[usuarioId]?.find((vinculo) => vinculo.atelieId === atelieId) ?? null;
  },
  async listRelacionamentosUsuario(usuarioId) {
    return VINCULOS[usuarioId] ?? [];
  },
};

function criarApp(opcoes: { configurarInfra: boolean; autorizacao?: AtelieAutorizacaoRepository }) {
  const persistidas: unknown[] = [];
  const auditoria: unknown[] = [];
  const auditService: SecurityAuditService = {
    async recordAuthorizationDenial(input) {
      auditoria.push(input);
      return input as never;
    },
  };
  const repository: PecaRepository = {
    async criarComFotos(dados) {
      persistidas.push(dados);
      return {
        ...dados,
        id: 'peca-1',
        fotos: dados.fotos.map((foto, index) => ({ id: `foto-${index}`, url: foto.url, isPrincipal: foto.isPrincipal })),
      };
    },
    async atualizarDados(dados) {
      // Só a peça `peca-1` existe, e apenas no atelie-a.
      if (dados.pecaId !== 'peca-1' || dados.atelieId !== 'atelie-a') return null;
      persistidas.push(dados);
      const { pecaId, fotos, ...campos } = dados;
      return {
        ...campos,
        id: pecaId,
        quantidadeEstoque: 4,
        status: 'DISPONIVEL',
        fotos: (fotos ?? []).map((foto, index) => ({ id: `nova-${index}`, url: foto.url, isPrincipal: foto.isPrincipal })),
      };
    },
    async listarFotos(atelieId, pecaId) {
      if (pecaId !== 'peca-1' || atelieId !== 'atelie-a') return null;
      return [
        { id: 'foto-a', url: 'https://storage.test/a.webp', caminhoArmazenamento: 'atelie-a/a.webp' },
        { id: 'foto-b', url: 'https://storage.test/b.webp', caminhoArmazenamento: 'atelie-a/b.webp' },
      ];
    },
  };

  const removidos: string[] = [];
  let uploads = 0;
  const pecaService = opcoes.configurarInfra
    ? createPecaService({
        repository,
        processadorImagem: { async otimizar({ conteudo }) { return { conteudo, tipoMime: 'image/webp', extensao: 'webp' }; } },
        armazenamento: {
          async salvar({ atelieId }) {
            uploads += 1;
            return { url: `https://storage.test/${atelieId}/x${uploads}.webp`, caminho: `${atelieId}/x${uploads}.webp` };
          },
          async remover(caminhos) { removidos.push(...caminhos); },
        },
      })
    : createPecaService();

  const app = express();
  app.use(`/api/v1${PECAS_ROUTE_PATH}`, pecaJsonBodyParser);
  app.use(express.json());
  app.use(
    `/api/v1${PECAS_ROUTE_PATH}`,
    createPecaRoutes({
      authProvider,
      autorizacaoRepository: opcoes.autorizacao ?? autorizacaoRepository,
      auditService,
      pecaService,
    }),
  );
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => errorHandler(err, req, res, next));
  return { app, persistidas, auditoria, removidos };
}

async function comServidor(app: express.Express, executar: (baseUrl: string) => Promise<void>) {
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const endereco = server.address();
  assert.ok(endereco && typeof endereco === 'object');
  try {
    await executar(`http://127.0.0.1:${endereco.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function postarPeca(baseUrl: string, atelieId: string, corpo: unknown, usuario?: string) {
  const res = await fetch(`${baseUrl}/api/v1/atelies/${atelieId}/pecas`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(usuario ? { Authorization: `Bearer tok:${usuario}` } : {}),
    },
    body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

describe('POST /api/v1/atelies/:atelieId/pecas (HTTP com dublês)', () => {
  it('201: titular publica peça DISPONIVEL com fotos associadas e is_fragil persistido', async () => {
    const { app, persistidas } = criarApp({ configurarInfra: true });
    await comServidor(app, async (baseUrl) => {
      const res = await postarPeca(baseUrl, 'atelie-a', { ...corpoPecaValido(), atelieId: 'atelie-forjado' }, 'titular');
      assert.equal(res.status, 201);
      assert.equal(res.body.status, 'DISPONIVEL');
      assert.equal(res.body.atelieId, 'atelie-a');
      assert.equal(res.body.isFragil, true);
      assert.equal((res.body.fotos as unknown[]).length, 2);
      assert.equal(persistidas.length, 1);
    });
  });

  it('201: curador vinculado a ateliê ATIVO pode catalogar (GERENCIAR_CATALOGO)', async () => {
    const { app } = criarApp({ configurarInfra: true });
    await comServidor(app, async (baseUrl) => {
      assert.equal((await postarPeca(baseUrl, 'atelie-a', corpoPecaValido(), 'curador')).status, 201);
    });
  });

  it('422: peso de 30g é rejeitado com a mensagem oficial e nada é persistido (TC04 4A)', async () => {
    const { app, persistidas } = criarApp({ configurarInfra: true });
    await comServidor(app, async (baseUrl) => {
      const res = await postarPeca(baseUrl, 'atelie-a', { ...corpoPecaValido(), pesoGramas: 30 }, 'titular');
      assert.equal(res.status, 422);
      assert.equal(res.body.erro, MENSAGEM_PESO_MINIMO);
      assert.equal(res.body.codigo, 'PECA_DADOS_INVALIDOS');
      assert.equal(persistidas.length, 0);
    });
  });

  it('422: altura 0 e menos de 2 fotos são rejeitados (TC04 4B)', async () => {
    const { app, persistidas } = criarApp({ configurarInfra: true });
    await comServidor(app, async (baseUrl) => {
      const altura = await postarPeca(baseUrl, 'atelie-a', { ...corpoPecaValido(), alturaCm: 0 }, 'titular');
      assert.equal(altura.status, 422);
      assert.match(String(altura.body.erro), /A altura deve ser maior que zero/);
      const fotos = await postarPeca(baseUrl, 'atelie-a', { ...corpoPecaValido(), fotos: [] }, 'titular');
      assert.equal(fotos.status, 422);
      assert.equal(persistidas.length, 0);
    });
  });

  it('401: sem credencial, antes de validar o corpo', async () => {
    const { app } = criarApp({ configurarInfra: true });
    await comServidor(app, async (baseUrl) => {
      assert.equal((await postarPeca(baseUrl, 'atelie-a', corpoPecaValido())).status, 401);
    });
  });

  it('403: usuário sem vínculo, curador de ateliê SUSPENSO ou em outro ateliê — com auditoria', async () => {
    const { app, auditoria, persistidas } = criarApp({ configurarInfra: true });
    await comServidor(app, async (baseUrl) => {
      assert.equal((await postarPeca(baseUrl, 'atelie-a', corpoPecaValido(), 'comprador')).status, 403);
      assert.equal((await postarPeca(baseUrl, 'atelie-s', corpoPecaValido(), 'curador')).status, 403);
      assert.equal((await postarPeca(baseUrl, 'atelie-b', corpoPecaValido(), 'titular')).status, 403);
    });
    assert.equal(auditoria.length, 3);
    assert.equal(persistidas.length, 0);
  });

  it('503: sem Storage/processamento configurados, nunca simula sucesso', async () => {
    const { app } = criarApp({ configurarInfra: false });
    await comServidor(app, async (baseUrl) => {
      const res = await postarPeca(baseUrl, 'atelie-a', corpoPecaValido(), 'titular');
      assert.equal(res.status, 503);
      assert.equal(res.body.codigo, 'PROCESSAMENTO_IMAGEM_INDISPONIVEL');
    });
  });

  it('503: sem persistência de vínculos de ateliê, o RBAC falha fechado', async () => {
    // Usa o adaptador real não configurado (o mesmo da produção) para comprovar o 503
    const { app, persistidas } = criarApp({
      configurarInfra: true,
      autorizacao: unconfiguredAtelieAutorizacaoRepository,
    });
    await comServidor(app, async (baseUrl) => {
      const res = await postarPeca(baseUrl, 'atelie-a', corpoPecaValido(), 'titular');
      assert.equal(res.status, 503);
      assert.equal(res.body.codigo, 'PERSISTENCIA_INDISPONIVEL');
    });
    assert.equal(persistidas.length, 0);
  });

  it('400 para JSON malformado e 413 para corpo acima do limite da rota', async () => {
    const { app } = criarApp({ configurarInfra: true });
    await comServidor(app, async (baseUrl) => {
      const malformado = await postarPeca(baseUrl, 'atelie-a', '{"titulo":', 'titular');
      assert.equal(malformado.status, 400);
      const enorme = await postarPeca(baseUrl, 'atelie-a', { lixo: 'a'.repeat(40 * 1024 * 1024) }, 'titular');
      assert.equal(enorme.status, 413);
    });
  });
});

function corpoEdicaoValido(): Record<string, unknown> {
  const { fotos: _fotos, ...dados } = corpoPecaValido();
  return { ...dados, titulo: 'Casal de Feira (edição revisada)', preco: 210, isFragil: false };
}

async function editarPeca(baseUrl: string, atelieId: string, pecaId: string, corpo: unknown, usuario?: string) {
  const res = await fetch(`${baseUrl}/api/v1/atelies/${atelieId}/pecas/${pecaId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...(usuario ? { Authorization: `Bearer tok:${usuario}` } : {}),
    },
    body: JSON.stringify(corpo),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

describe('PATCH /api/v1/atelies/:atelieId/pecas/:pecaId (HTTP com dublês)', () => {
  it('200: titular e curador vinculado editam dados e cubagem; estoque e status não mudam', async () => {
    const { app, persistidas } = criarApp({ configurarInfra: true });
    await comServidor(app, async (baseUrl) => {
      const titular = await editarPeca(baseUrl, 'atelie-a', 'peca-1', corpoEdicaoValido(), 'titular');
      assert.equal(titular.status, 200);
      assert.equal(titular.body.titulo, 'Casal de Feira (edição revisada)');
      assert.equal(titular.body.preco, 210);
      assert.equal(titular.body.isFragil, false);
      assert.equal(titular.body.quantidadeEstoque, 4);

      const curador = await editarPeca(baseUrl, 'atelie-a', 'peca-1', corpoEdicaoValido(), 'curador');
      assert.equal(curador.status, 200);
    });
    assert.equal(persistidas.length, 2);
    // Campos fora do escopo da edição não chegam à persistência.
    assert.ok(!('quantidadeEstoque' in (persistidas[0] as object)));
    assert.ok(!('status' in (persistidas[0] as object)));
  });

  it('422: mantém a Invariante 2 (peso mínimo) e exige todos os campos', async () => {
    const { app, persistidas } = criarApp({ configurarInfra: true });
    await comServidor(app, async (baseUrl) => {
      const peso = await editarPeca(baseUrl, 'atelie-a', 'peca-1', { ...corpoEdicaoValido(), pesoGramas: 30 }, 'titular');
      assert.equal(peso.status, 422);
      assert.equal(peso.body.erro, MENSAGEM_PESO_MINIMO);

      const { isFragil: _isFragil, ...semFragilidade } = corpoEdicaoValido();
      const fragil = await editarPeca(baseUrl, 'atelie-a', 'peca-1', semFragilidade, 'titular');
      assert.equal(fragil.status, 422);
    });
    assert.equal(persistidas.length, 0);
  });

  it('200: sem `fotos` no corpo, as fotos da peça não são tocadas', async () => {
    const { app, persistidas, removidos } = criarApp({ configurarInfra: true });
    await comServidor(app, async (baseUrl) => {
      assert.equal((await editarPeca(baseUrl, 'atelie-a', 'peca-1', corpoEdicaoValido(), 'titular')).status, 200);
    });
    assert.equal((persistidas[0] as { fotos?: unknown }).fotos, undefined);
    assert.deepEqual(removidos, []);
  });

  it('200: mantém, remove e adiciona fotos na ordem enviada, com a capa indicada', async () => {
    const { app, persistidas, removidos } = criarApp({ configurarInfra: true });
    await comServidor(app, async (baseUrl) => {
      const res = await editarPeca(
        baseUrl,
        'atelie-a',
        'peca-1',
        { ...corpoEdicaoValido(), fotos: [FOTO_PNG, { id: 'foto-a' }], indiceFotoPrincipal: 1 },
        'titular',
      );
      assert.equal(res.status, 200);
    });
    const { fotos } = persistidas[0] as { fotos: { url: string; caminhoArmazenamento: string; isPrincipal: boolean }[] };
    assert.deepEqual(fotos, [
      { url: 'https://storage.test/atelie-a/x1.webp', caminhoArmazenamento: 'atelie-a/x1.webp', isPrincipal: false },
      { url: 'https://storage.test/a.webp', caminhoArmazenamento: 'atelie-a/a.webp', isPrincipal: true },
    ]);
    // A foto-b saiu da peça: o arquivo é apagado do Storage depois de gravar.
    assert.deepEqual(removidos, ['atelie-a/b.webp']);
  });

  it('422: menos de 2 fotos, foto de outra peça ou id repetido — nada é gravado', async () => {
    const { app, persistidas, removidos } = criarApp({ configurarInfra: true });
    await comServidor(app, async (baseUrl) => {
      const poucas = await editarPeca(baseUrl, 'atelie-a', 'peca-1', { ...corpoEdicaoValido(), fotos: [{ id: 'foto-a' }] }, 'titular');
      assert.equal(poucas.status, 422);

      const alheia = await editarPeca(
        baseUrl,
        'atelie-a',
        'peca-1',
        { ...corpoEdicaoValido(), fotos: [{ id: 'foto-a' }, { id: 'foto-de-outra-peca' }] },
        'titular',
      );
      assert.equal(alheia.status, 422);

      const repetida = await editarPeca(
        baseUrl,
        'atelie-a',
        'peca-1',
        { ...corpoEdicaoValido(), fotos: [{ id: 'foto-a' }, { id: 'foto-a' }] },
        'titular',
      );
      assert.equal(repetida.status, 422);
    });
    assert.equal(persistidas.length, 0);
    assert.deepEqual(removidos, []);
  });

  it('404: peça inexistente no ateliê', async () => {
    const { app } = criarApp({ configurarInfra: true });
    await comServidor(app, async (baseUrl) => {
      const res = await editarPeca(baseUrl, 'atelie-a', 'peca-inexistente', corpoEdicaoValido(), 'titular');
      assert.equal(res.status, 404);
    });
  });

  it('401 sem credencial e 403 sem vínculo ou em ateliê SUSPENSO', async () => {
    const { app, persistidas } = criarApp({ configurarInfra: true });
    await comServidor(app, async (baseUrl) => {
      assert.equal((await editarPeca(baseUrl, 'atelie-a', 'peca-1', corpoEdicaoValido())).status, 401);
      assert.equal((await editarPeca(baseUrl, 'atelie-a', 'peca-1', corpoEdicaoValido(), 'comprador')).status, 403);
      assert.equal((await editarPeca(baseUrl, 'atelie-s', 'peca-1', corpoEdicaoValido(), 'curador')).status, 403);
    });
    assert.equal(persistidas.length, 0);
  });
});

describe('Montagem no app real (sem banco)', () => {
  it('a rota existe no app de produção, exige autenticação e aceita corpo acima de 100 KB', async () => {
    const { app } = await import('../../src/app.js');
    await comServidor(app, async (baseUrl) => {
      // 300 KB: acima do limite do parser global; deve chegar ao middleware de autenticação (401), não 413/404
      const res = await postarPeca(baseUrl, 'atelie-a', { ...corpoPecaValido(), descricao: 'a'.repeat(300 * 1024) });
      assert.equal(res.status, 401);
    });
  });

  it('o parser global continua limitado a 100 KB nas demais rotas', async () => {
    const { app } = await import('../../src/app.js');
    await comServidor(app, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'x@y.z', password: 'a'.repeat(300 * 1024) }),
      });
      assert.notEqual(res.status, 200);
      assert.equal(res.status >= 400, true);
    });
  });
});
