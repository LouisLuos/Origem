/**
 * SIMULACOES_ACADEMICAS_EM_PRODUCAO: libera frete stub_local e pagamento local_sandbox no deploy
 * de demonstração, sem afrouxar nada quando a variável está desligada.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseEnv } from '../../src/config/env.js';
import {
  createFreteProviderFromEnv,
  validarConfiguracaoProvedorFrete,
} from '../../src/integrations/frete.provider.js';
import { DEFAULT_LOCAL_SANDBOX_WEBHOOK_SECRET } from '../../src/integrations/localSandbox.gateway.js';
import {
  createPaymentGatewayFromEnv,
  validarConfiguracaoGatewayPagamento,
} from '../../src/integrations/paymentGateway.factory.js';

const baseProducao = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
  JWT_SECRET: 'segredo_forte_producao_com_mais_de_32_caracteres_1234',
  PIX_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  PAYMENT_GATEWAY: 'local_sandbox',
  FRETE_PROVIDER: 'stub_local',
  PAYMENT_LOCAL_SANDBOX_WEBHOOK_SECRET: 'segredo-proprio-do-deploy-academico',
};

function caminhosComErro(raw: Record<string, string | undefined>): string[] {
  const resultado = parseEnv(raw);
  return resultado.success ? [] : resultado.error.issues.map((issue) => issue.path.join('.'));
}

describe('SIMULACOES_ACADEMICAS_EM_PRODUCAO', () => {
  it('fica desligada por padrão e mantém o bloqueio em produção', () => {
    const erros = caminhosComErro(baseProducao);
    assert.ok(erros.includes('PAYMENT_GATEWAY'));
    assert.ok(erros.includes('FRETE_PROVIDER'));
    assert.deepEqual(caminhosComErro({ ...baseProducao, SIMULACOES_ACADEMICAS_EM_PRODUCAO: 'false' }).sort(), erros.sort());
  });

  it('aceita stub_local e local_sandbox em produção quando ligada', () => {
    const resultado = parseEnv({ ...baseProducao, SIMULACOES_ACADEMICAS_EM_PRODUCAO: 'true' });
    assert.equal(resultado.success, true);
    assert.equal(resultado.data?.SIMULACOES_ACADEMICAS_EM_PRODUCAO, true);
  });

  it('exige segredo de webhook próprio para local_sandbox em produção', () => {
    const semSegredo = { ...baseProducao, SIMULACOES_ACADEMICAS_EM_PRODUCAO: 'true', PAYMENT_LOCAL_SANDBOX_WEBHOOK_SECRET: undefined };
    assert.deepEqual(caminhosComErro(semSegredo), ['PAYMENT_LOCAL_SANDBOX_WEBHOOK_SECRET']);

    const segredoPublico = {
      ...baseProducao,
      SIMULACOES_ACADEMICAS_EM_PRODUCAO: 'true',
      PAYMENT_LOCAL_SANDBOX_WEBHOOK_SECRET: DEFAULT_LOCAL_SANDBOX_WEBHOOK_SECRET,
    };
    assert.deepEqual(caminhosComErro(segredoPublico), ['PAYMENT_LOCAL_SANDBOX_WEBHOOK_SECRET']);
  });

  it('só frete simulado não exige segredo de pagamento', () => {
    const resultado = parseEnv({
      ...baseProducao,
      SIMULACOES_ACADEMICAS_EM_PRODUCAO: 'true',
      PAYMENT_GATEWAY: 'disabled',
      PAYMENT_LOCAL_SANDBOX_WEBHOOK_SECRET: undefined,
    });
    assert.equal(resultado.success, true);
  });

  it('não libera http_sandbox nem e-mail local_sandbox', () => {
    const erros = caminhosComErro({
      ...baseProducao,
      SIMULACOES_ACADEMICAS_EM_PRODUCAO: 'true',
      PAYMENT_GATEWAY: 'http_sandbox',
      EMAIL_PROVIDER: 'local_sandbox',
    });
    assert.ok(erros.includes('PAYMENT_GATEWAY'));
    assert.ok(erros.includes('EMAIL_PROVIDER'));
  });

  it('factories de frete e pagamento respeitam a variável em produção', () => {
    const ligada = { NODE_ENV: 'production', SIMULACOES_ACADEMICAS_EM_PRODUCAO: true } as const;
    const desligada = { NODE_ENV: 'production', SIMULACOES_ACADEMICAS_EM_PRODUCAO: false } as const;

    assert.equal(validarConfiguracaoProvedorFrete({ ...desligada, FRETE_PROVIDER: 'stub_local' }).valido, false);
    assert.equal(validarConfiguracaoGatewayPagamento({ ...desligada, PAYMENT_GATEWAY: 'local_sandbox' }).valido, false);

    const frete = createFreteProviderFromEnv({ ...ligada, FRETE_PROVIDER: 'stub_local' });
    assert.equal(frete.nome, 'stub_local');
    assert.equal(frete.configurado, true);

    const gateway = createPaymentGatewayFromEnv({
      ...ligada,
      PAYMENT_GATEWAY: 'local_sandbox',
      PAYMENT_LOCAL_SANDBOX_WEBHOOK_SECRET: 'segredo-proprio-do-deploy-academico',
    });
    assert.equal(gateway.nome, 'local_sandbox');
    assert.equal(gateway.configurado, true);

    assert.equal(
      validarConfiguracaoGatewayPagamento({ ...ligada, PAYMENT_GATEWAY: 'http_sandbox' }).valido,
      false,
      'http_sandbox continua exigindo endpoint e segredo próprios',
    );
  });
});
