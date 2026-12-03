import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  extractRelativeResetPath,
  isValidRecoveryTokenFormat,
  passwordRequirements,
  validatePasswordResetForm,
  validateRecoveryEmail,
} from '../src/utils/passwordRecovery.util.ts';

const VALID_TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde';

describe('HU-02 (Escopo Acadêmico) · Validação e fluxo frontend de recuperação de senha', () => {
  it('valida formato do e-mail na tela ForgotPassword', () => {
    assert.equal(validateRecoveryEmail('maria@origem.pe.br'), null);
    assert.equal(validateRecoveryEmail('  maria.silva@dominio.com.br '), null);
    assert.match(validateRecoveryEmail('') ?? '', /e-mail válido/i);
    assert.match(validateRecoveryEmail('sem-arroba') ?? '', /e-mail válido/i);
  });

  it('valida formato criptográfico (43 chars base64url) do token na tela ResetPassword', () => {
    assert.equal(VALID_TOKEN.length, 43);
    assert.equal(isValidRecoveryTokenFormat(VALID_TOKEN), true);
    assert.equal(isValidRecoveryTokenFormat('curto'), false);
    assert.equal(isValidRecoveryTokenFormat(`${VALID_TOKEN}!`), false);
    assert.equal(isValidRecoveryTokenFormat(''), false);
  });

  it('valida requisitos visuais de força de senha e confirmação na tela ResetPassword', () => {
    assert.equal(passwordRequirements.length, 4);
    assert.equal(validatePasswordResetForm('NovaSenha@2026', 'NovaSenha@2026'), null);

    // Senhas fora dos critérios
    assert.match(validatePasswordResetForm('Aa1@', 'Aa1@') ?? '', /requisitos/i);
    assert.match(validatePasswordResetForm('senhasemaiuscula1@', 'senhasemaiuscula1@') ?? '', /requisitos/i);
    assert.match(validatePasswordResetForm('SenhaSemNumero@', 'SenhaSemNumero@') ?? '', /requisitos/i);
    assert.match(validatePasswordResetForm('SenhaSemSimbolo1', 'SenhaSemSimbolo1') ?? '', /requisitos/i);

    // Confirmação divergente
    assert.match(validatePasswordResetForm('NovaSenha@2026', 'OutraSenha@2026') ?? '', /não conferem/i);
  });

  it('extrai caminho relativo seguro do link simulado sandbox para abrir /redefinir-senha', () => {
    assert.equal(
      extractRelativeResetPath({ caminhoRelativo: `/redefinir-senha?token=${VALID_TOKEN}` }),
      `/redefinir-senha?token=${VALID_TOKEN}`,
    );
    assert.equal(
      extractRelativeResetPath({
        urlRedefinicao: `http://localhost:3000/redefinir-senha?token=${VALID_TOKEN}`,
      }),
      `/redefinir-senha?token=${VALID_TOKEN}`,
    );
    assert.equal(
      extractRelativeResetPath({ token: VALID_TOKEN }),
      `/redefinir-senha?token=${VALID_TOKEN}`,
    );
    assert.equal(extractRelativeResetPath({ token: 'invalido' }), null);
  });
});
