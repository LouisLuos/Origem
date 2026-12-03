import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { Server } from 'node:http';
import { describe, it } from 'node:test';
import express, { type NextFunction, type Request, type Response } from 'express';
import { SignJWT } from 'jose';
import { env, parseEnv } from '../../src/config/env.js';
import {
  createEmailProviderFromEnv,
  validarConfiguracaoProvedorEmail,
} from '../../src/integrations/email.provider.js';
import { createEnvioEmailRecuperacaoFromEnv } from '../../src/integrations/emailRecuperacaoSenha.queue.js';
import {
  createInMemoryStubRecuperacaoSenhaRepository,
  LocalSandboxEmailRecuperacaoQueue,
  type UsuarioStubRecuperacao,
} from '../../src/integrations/localSandboxRecuperacaoSenha.adapter.js';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import type {
  AuthRepository,
  AuthUserRecord,
  LoginAttemptRecord,
} from '../../src/repositories/contracts/authentication.contracts.js';
import { createAuthRoutes } from '../../src/routes/auth.routes.js';
import { createAuthService } from '../../src/services/auth.service.js';
import {
  createRecuperacaoSenhaService,
  hashTokenRecuperacao,
  MENSAGEM_SOLICITACAO_RECUPERACAO,
} from '../../src/services/recuperacaoSenha.service.js';
import {
  createJwtAuthIdentityProvider,
  type SessionTokenService,
} from '../../src/utils/authToken.util.js';
import { passwordHasher } from '../../src/utils/password.util.js';

function criarCenarioIntegradoHu02(options?: { readonly sandboxEnabled?: boolean }) {
  // Inicia o relógio simulado 35 min no passado para testar expiração de 30 min sem ultrapassar o relógio real
  let relogioAtual = new Date(Date.now() - 35 * 60_000);
  const usuarios = new Map<string, UsuarioStubRecuperacao>();
  const tentativasLogin = new Map<string, LoginAttemptRecord>();
  const jwtSecret = new TextEncoder().encode(env.JWT_SECRET);

  const testTokenService: SessionTokenService = {
    async issue(user) {
      const iat = Math.floor(relogioAtual.getTime() / 1000);
      return new SignJWT({ email: user.email })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(user.id)
        .setJti(crypto.randomUUID())
        .setIssuedAt(iat)
        .setExpirationTime(iat + 7 * 24 * 60 * 60)
        .sign(jwtSecret);
    },
  };

  const stubAuthRepo: AuthRepository = {
    async findByEmail(email) {
      const normalizado = email.trim().toLowerCase();
      for (const u of usuarios.values()) {
        if (u.email.toLowerCase() === normalizado) {
          return {
            id: u.id,
            name: u.nome,
            email: u.email,
            cpfCnpj: '52998224725',
            whatsapp: '81999998888',
            passwordHash: u.senhaHash,
            status: u.status,
            roles: ['COMPRADOR'],
          } satisfies AuthUserRecord;
        }
      }
      return null;
    },
    async findById(id) {
      const u = usuarios.get(id);
      if (!u) return null;
      return {
        id: u.id,
        name: u.nome,
        email: u.email,
        cpfCnpj: '52998224725',
        whatsapp: '81999998888',
        passwordHash: u.senhaHash,
        status: u.status,
        roles: ['COMPRADOR'],
      } satisfies AuthUserRecord;
    },
    async createBuyer(input) {
      const id = crypto.randomUUID();
      usuarios.set(id, {
        id,
        nome: input.name,
        email: input.email,
        status: 'ATIVO',
        senhaHash: input.passwordHash,
        sessoesValidasDesde: null,
      });
      return {
        id,
        name: input.name,
        email: input.email,
        cpfCnpj: input.cpfCnpj,
        whatsapp: input.whatsapp,
        passwordHash: input.passwordHash,
        status: 'ATIVO',
        roles: ['COMPRADOR'],
      };
    },
    async updateName(userId, name) {
      const u = usuarios.get(userId)!;
      u.nome = name;
      return (await this.findById(userId))!;
    },
    async listUsers() {
      const res: AuthUserRecord[] = [];
      for (const u of usuarios.values()) {
        res.push((await this.findById(u.id))!);
      }
      return res;
    },
    async findLoginAttempt(email) {
      return tentativasLogin.get(email) ?? null;
    },
    async recordFailedLogin(email) {
      const atual = tentativasLogin.get(email);
      const count = (atual?.failedCount ?? 0) + 1;
      const lockedUntil = count >= 5 ? new Date(relogioAtual.getTime() + 15 * 60_000) : null;
      const registro: LoginAttemptRecord = { email, failedCount: count, lockedUntil };
      tentativasLogin.set(email, registro);
      return registro;
    },
    async clearLoginAttempts(email) {
      tentativasLogin.delete(email);
    },
  };

  const stubRecup = createInMemoryStubRecuperacaoSenhaRepository(usuarios);
  const sandboxOutbox = new LocalSandboxEmailRecuperacaoQueue(() => relogioAtual);
  const authService = createAuthService({
    repository: stubAuthRepo,
    passwordHasher,
    now: () => relogioAtual,
  });
  const recuperacaoService = createRecuperacaoSenhaService({
    repository: stubRecup.repository,
    envioEmail: sandboxOutbox,
    passwordHasher,
    now: () => relogioAtual,
    urlPublica: 'http://localhost:3000',
  });
  const authProvider = createJwtAuthIdentityProvider(async (usuarioId) => {
    const u = usuarios.get(usuarioId);
    return u ? u.sessoesValidasDesde : 'INEXISTENTE';
  });

  const app = express();
  app.use(express.json());
  app.use(
    '/api/v1/auth',
    createAuthRoutes({
      service: authService,
      repository: stubAuthRepo,
      tokenService: testTokenService,
      authProvider,
      recuperacaoService,
      sandboxEmailOutbox: sandboxOutbox,
      sandboxEnabled: options?.sandboxEnabled ?? true,
    }),
  );
  app.use((error: unknown, req: Request, res: Response, next: NextFunction) =>
    errorHandler(error, req, res, next),
  );

  return {
    app,
    usuarios,
    stubRecup,
    sandboxOutbox,
    async iniciar() {
      const server: Server = await new Promise((resolve) => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
      });
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Falha ao abrir porta de teste.');
      return {
        baseUrl: `http://127.0.0.1:${address.port}/api/v1/auth`,
        fechar: () => new Promise<void>((resolve) => server.close(() => resolve())),
      };
    },
    avancarSegundos(segundos: number) {
      relogioAtual = new Date(relogioAtual.getTime() + segundos * 1000);
    },
  };
}

function extrairCookieSessao(setCookieHeader: string | null): string {
  assert.ok(setCookieHeader, 'Cabeçalho Set-Cookie esperado');
  const match = setCookieHeader.match(/origem_session=([^;]+)/);
  assert.ok(match?.[1], 'Cookie origem_session esperado');
  return `origem_session=${match[1]}`;
}

describe('HU-02 (Escopo Acadêmico) · Recuperação Segura de Senha em Modo Sandbox Local', () => {
  it('bloqueia EMAIL_PROVIDER=local_sandbox em NODE_ENV=production e habilita em development/test', () => {
    const prod = parseEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/db',
      JWT_SECRET: 'segredo-super-forte-com-mais-de-32-caracteres-1234',
      PIX_ENCRYPTION_KEY: 'a'.repeat(64),
      EMAIL_PROVIDER: 'local_sandbox',
    });
    assert.equal(prod.success, false);

    const validacaoProd = validarConfiguracaoProvedorEmail({
      NODE_ENV: 'production',
      EMAIL_PROVIDER: 'local_sandbox',
    });
    assert.equal(validacaoProd.valido, false);
    assert.equal(validacaoProd.configurado, false);

    const dev = parseEnv({
      NODE_ENV: 'development',
      DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/db',
      EMAIL_PROVIDER: 'local_sandbox',
    });
    assert.equal(dev.success, true);

    const emailProvider = createEmailProviderFromEnv({
      NODE_ENV: 'test',
      EMAIL_PROVIDER: 'local_sandbox',
    });
    assert.equal(emailProvider.nome, 'local_sandbox');
    assert.equal(emailProvider.configurado, true);

    const queue = createEnvioEmailRecuperacaoFromEnv({
      NODE_ENV: 'test',
      EMAIL_PROVIDER: 'local_sandbox',
    });
    assert.ok(queue instanceof LocalSandboxEmailRecuperacaoQueue);
  });

  it('oculta endpoint sandbox com HTTP 404 quando modo sandbox está desativado', async () => {
    const cenario = criarCenarioIntegradoHu02({ sandboxEnabled: false });
    const srv = await cenario.iniciar();
    try {
      const res = await fetch(
        `${srv.baseUrl}/sandbox/recuperacao-ultimo-link?email=maria@origem.pe.br`,
      );
      assert.equal(res.status, 404);
      const body = (await res.json()) as { codigo?: string };
      assert.equal(body.codigo, 'SANDBOX_INDISPONIVEL');
    } finally {
      await srv.fechar();
    }
  });

  it('executa fluxo ponta a ponta: anti-enumeração, link/token simulado, invalidação anterior, expiração, senha fraca, uso único, revogação de sessão e login com nova senha', async () => {
    const cenario = criarCenarioIntegradoHu02({ sandboxEnabled: true });
    const srv = await cenario.iniciar();
    try {
      const emailExistente = 'maria.silva@origem.pe.br';
      const senhaAntiga = 'SenhaAntiga@2026';
      const senhaNova = 'NovaSenhaForte#2026';

      // 1. Cadastra usuário e valida sessão ativa com a senha antiga
      const resCadastro = await fetch(`${srv.baseUrl}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Maria da Silva',
          email: emailExistente,
          cpfCnpj: '52998224725',
          whatsapp: '81999998888',
          password: senhaAntiga,
        }),
      });
      assert.equal(resCadastro.status, 201);
      const cookieSessaoAntiga = extrairCookieSessao(resCadastro.headers.get('set-cookie'));

      const resMeAntes = await fetch(`${srv.baseUrl}/me`, {
        headers: { Cookie: cookieSessaoAntiga },
      });
      assert.equal(resMeAntes.status, 200);

      // 2. Solicitação para e-mail INEXISTENTE: mesma resposta genérica 200, sem gerar token nem vazar existência
      const resInexistente = await fetch(`${srv.baseUrl}/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'naoexiste@origem.pe.br' }),
      });
      assert.equal(resInexistente.status, 200);
      assert.deepEqual(await resInexistente.json(), {
        mensagem: MENSAGEM_SOLICITACAO_RECUPERACAO,
      });

      const resSandboxInexistente = await fetch(
        `${srv.baseUrl}/sandbox/recuperacao-ultimo-link?email=naoexiste@origem.pe.br`,
      );
      assert.equal(resSandboxInexistente.status, 200);
      const bodySandboxInexistente = (await resSandboxInexistente.json()) as {
        simulado: boolean;
        envio: unknown;
      };
      assert.equal(bodySandboxInexistente.simulado, true);
      assert.equal(bodySandboxInexistente.envio, null);
      assert.equal(cenario.stubRecup.listarTokens().length, 0);

      // 3. Solicitação #1 para e-mail EXISTENTE -> gera token simulado #1 (armazena apenas SHA-256)
      const resSolicitacao1 = await fetch(`${srv.baseUrl}/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: '  MARIA.SILVA@origem.pe.br ' }),
      });
      assert.equal(resSolicitacao1.status, 200);
      assert.deepEqual(await resSolicitacao1.json(), {
        mensagem: MENSAGEM_SOLICITACAO_RECUPERACAO,
      });

      const resLink1 = await fetch(
        `${srv.baseUrl}/sandbox/recuperacao-ultimo-link?email=${encodeURIComponent(emailExistente)}`,
      );
      assert.equal(resLink1.status, 200);
      const link1 = (await resLink1.json()) as {
        simulado: true;
        envio: { token: string; caminhoRelativo: string; validadeMinutos: number };
      };
      assert.equal(link1.simulado, true);
      assert.equal(link1.envio.validadeMinutos, 30);
      assert.match(link1.envio.token, /^[A-Za-z0-9_-]{43}$/);
      assert.equal(link1.envio.caminhoRelativo, `/redefinir-senha?token=${link1.envio.token}`);

      // Garante que apenas o hash SHA-256 foi salvo no armazenamento temporário
      const tokensApos1 = cenario.stubRecup.listarTokens();
      assert.equal(tokensApos1.length, 1);
      assert.equal(tokensApos1[0]!.tokenHash, hashTokenRecuperacao(link1.envio.token));
      assert.notEqual(tokensApos1[0]!.tokenHash, link1.envio.token);

      // 4. Solicitação #2 -> invalida automaticamente o token #1 anterior
      const resSolicitacao2 = await fetch(`${srv.baseUrl}/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailExistente }),
      });
      assert.equal(resSolicitacao2.status, 200);

      const resLink2 = await fetch(
        `${srv.baseUrl}/sandbox/recuperacao-ultimo-link?email=${encodeURIComponent(emailExistente)}`,
      );
      const link2 = (await resLink2.json()) as { envio: { token: string } };
      assert.notEqual(link2.envio.token, link1.envio.token);

      // Token #1 foi invalidado e deve falhar
      const resResetToken1 = await fetch(`${srv.baseUrl}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: link1.envio.token, password: senhaNova }),
      });
      assert.equal(resResetToken1.status, 400);
      assert.equal(((await resResetToken1.json()) as { codigo?: string }).codigo, 'TOKEN_RECUPERACAO_INVALIDO');

      // 5. Token malformado/inválido -> 400
      const resTokenInvalido = await fetch(`${srv.baseUrl}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: 'token-curto-invalido', password: senhaNova }),
      });
      assert.equal(resTokenInvalido.status, 400);

      // 6. Senha fora dos critérios -> 400 (não consome token #2)
      const resSenhaFraca = await fetch(`${srv.baseUrl}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: link2.envio.token, password: 'fraca' }),
      });
      assert.equal(resSenhaFraca.status, 400);

      // 7. Expiração do token #2 após 30 minutos -> 400 TOKEN_RECUPERACAO_INVALIDO
      cenario.avancarSegundos(30 * 60 + 5);
      const resTokenExpirado = await fetch(`${srv.baseUrl}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: link2.envio.token, password: senhaNova }),
      });
      assert.equal(resTokenExpirado.status, 400);
      assert.equal(
        ((await resTokenExpirado.json()) as { codigo?: string }).codigo,
        'TOKEN_RECUPERACAO_INVALIDO',
      );

      // 8. Solicitação #3 -> token válido -> redefinição concluída com sucesso
      await fetch(`${srv.baseUrl}/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailExistente }),
      });
      const resLink3 = await fetch(
        `${srv.baseUrl}/sandbox/recuperacao-ultimo-link?email=${encodeURIComponent(emailExistente)}`,
      );
      const link3 = (await resLink3.json()) as { envio: { token: string } };

      // Avança 2 segundos para garantir que sessoesValidasDesde > iat do JWT anterior
      cenario.avancarSegundos(2);

      const resResetOk = await fetch(`${srv.baseUrl}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: link3.envio.token, password: senhaNova }),
      });
      assert.equal(resResetOk.status, 200);
      assert.match(resResetOk.headers.get('set-cookie') ?? '', /origem_session=;/);

      // 9. Reutilização do token #3 (uso único) -> bloqueada com 400 TOKEN_RECUPERACAO_INVALIDO
      const resReuso = await fetch(`${srv.baseUrl}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: link3.envio.token, password: 'OutraSenha#2026' }),
      });
      assert.equal(resReuso.status, 400);
      assert.equal(((await resReuso.json()) as { codigo?: string }).codigo, 'TOKEN_RECUPERACAO_INVALIDO');

      // 10. Sessão anterior é revogada (GET /me com cookie antigo -> 401)
      const resMeAposReset = await fetch(`${srv.baseUrl}/me`, {
        headers: { Cookie: cookieSessaoAntiga },
      });
      assert.equal(resMeAposReset.status, 401);

      // 11. Login com a senha ANTIGA falha (401)
      const resLoginAntiga = await fetch(`${srv.baseUrl}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailExistente, password: senhaAntiga }),
      });
      assert.equal(resLoginAntiga.status, 401);

      // 12. Login com a NOVA senha funciona (200) e emite nova sessão válida
      const resLoginNova = await fetch(`${srv.baseUrl}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailExistente, password: senhaNova }),
      });
      assert.equal(resLoginNova.status, 200);
      const novoCookie = extrairCookieSessao(resLoginNova.headers.get('set-cookie'));

      const resMeNovo = await fetch(`${srv.baseUrl}/me`, {
        headers: { Cookie: novoCookie },
      });
      assert.equal(resMeNovo.status, 200);
      const meBody = (await resMeNovo.json()) as { user: { email: string } };
      assert.equal(meBody.user.email, emailExistente);
    } finally {
      await srv.fechar();
    }
  });
});
