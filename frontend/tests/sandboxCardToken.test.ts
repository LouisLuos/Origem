import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  SANDBOX_TEST_CARDS,
  buildLocalSandboxCardToken,
  inferCardBrand,
  passesLuhn,
} from '../src/utils/sandboxCardToken.util.ts'

describe('HU-10 (Escopo Acadêmico) — Tokenização simulada de cartão no frontend (stub/sandbox)', () => {
  it('valida Luhn e bandeira para os cartões de teste sandbox (aprovado e recusado)', () => {
    const approvedDigits = SANDBOX_TEST_CARDS.approved.number.replace(/\D/g, '')
    const declinedDigits = SANDBOX_TEST_CARDS.declined.number.replace(/\D/g, '')

    assert.equal(passesLuhn(approvedDigits), true)
    assert.equal(passesLuhn(declinedDigits), true)
    assert.equal(passesLuhn('4111111111111112'), false)
    assert.equal(inferCardBrand(approvedDigits), 'Visa')
    assert.equal(inferCardBrand('5555555555554444'), 'Mastercard')
  })

  it('gera token sandbox aprovado sem vazar PAN completo no token', () => {
    const digits = SANDBOX_TEST_CARDS.approved.number.replace(/\D/g, '')
    const res = buildLocalSandboxCardToken(digits, { randomSuffix: 'teste1234567' })

    assert.equal(res.simulado, true)
    assert.equal(res.token, 'tok_sandbox_aprovado_teste1234567')
    assert.equal(res.bandeira, 'Visa')
    assert.equal(res.ultimosDigitos, '1111')
    assert.equal(res.token.includes(digits), false)
  })

  it('gera token sandbox recusado para cartões terminados em 0000/4000 ou recusa forçada', () => {
    const declinedDigits = SANDBOX_TEST_CARDS.declined.number.replace(/\D/g, '')
    const res1 = buildLocalSandboxCardToken(declinedDigits, { randomSuffix: 'recusa0001' })
    assert.equal(res1.token, 'tok_sandbox_recusado_recusa0001')
    assert.equal(res1.ultimosDigitos, '0000')

    const approvedDigits = SANDBOX_TEST_CARDS.approved.number.replace(/\D/g, '')
    const res2 = buildLocalSandboxCardToken(approvedDigits, {
      forceDecline: true,
      randomSuffix: 'recusa0002',
    })
    assert.equal(res2.token, 'tok_sandbox_recusado_recusa0002')
  })
})
