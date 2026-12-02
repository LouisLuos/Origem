import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { validateLogin, validateRegistration } from '../src/utils/authValidation.ts'

const validRegistration = {
  name: 'Maria da Silva',
  email: 'maria@email.com',
  cpfCnpj: '123.456.789-09',
  whatsapp: '(81) 99999-9999',
  password: 'Senha@123',
}

describe('CS-11 — validação dos formulários de login e cadastro', () => {
  it('aceita login com e-mail válido e senha preenchida', () => {
    assert.equal(validateLogin('maria@email.com', 'qualquer'), null)
  })

  it('rejeita login com e-mail inválido antes de checar a senha', () => {
    assert.equal(validateLogin('maria@', ''), 'E-mail inválido.')
  })

  it('rejeita login sem senha', () => {
    assert.equal(validateLogin('maria@email.com', ''), 'Informe sua senha.')
  })

  it('aceita cadastro com CPF e com CNPJ alfanumérico', () => {
    assert.equal(validateRegistration(validRegistration), null)
    assert.equal(validateRegistration({ ...validRegistration, cpfCnpj: '12.ABC.345/01DE-35' }), null)
    assert.equal(validateRegistration({ ...validRegistration, whatsapp: '(81) 3333-4444' }), null)
  })

  it('rejeita cadastro sem nome', () => {
    assert.equal(validateRegistration({ ...validRegistration, name: '   ' }), 'Informe seu nome.')
  })

  it('rejeita cadastro com e-mail inválido', () => {
    assert.equal(validateRegistration({ ...validRegistration, email: 'maria' }), 'E-mail inválido.')
  })

  it('rejeita documento que não tem 11 nem 14 caracteres', () => {
    assert.equal(validateRegistration({ ...validRegistration, cpfCnpj: '123.456' }), 'Informe um CPF ou CNPJ válido.')
  })

  it('rejeita WhatsApp sem DDD', () => {
    assert.equal(validateRegistration({ ...validRegistration, whatsapp: '99999-9999' }), 'Informe um WhatsApp com DDD.')
  })

  it('rejeita senha fora da política', () => {
    const message = 'A senha deve ter ao menos 8 caracteres, uma letra maiúscula, um número e um símbolo.'
    for (const password of ['Ab@1', 'senha@123', 'Senha@abc', 'Senha1234']) {
      assert.equal(validateRegistration({ ...validRegistration, password }), message)
    }
  })

  it('respeita a ordem original: nome é checado antes do e-mail', () => {
    assert.equal(validateRegistration({ ...validRegistration, name: '', email: 'x' }), 'Informe seu nome.')
  })
})
