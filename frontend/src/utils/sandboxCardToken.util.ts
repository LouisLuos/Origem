/**
 * Utilitários puros de validação e tokenização simulada (STUB/SANDBOX acadêmico) para cartão.
 * Nunca envia número completo (PAN) nem CVV ao backend Origem: gera apenas um token efêmero
 * `tok_sandbox_*` com bandeira e 4 últimos dígitos para testes locais da HU-10.
 */

export const SANDBOX_TEST_CARDS = {
  approved: {
    label: 'Cartão sandbox aprovado',
    number: '4111 1111 1111 1111',
    holder: 'MARIA ARTESANATO',
    expiry: '12/30',
    cvv: '123',
  },
  declined: {
    label: 'Cartão sandbox recusado',
    number: '4000 0000 0002 0000',
    holder: 'MARIA RECUSA',
    expiry: '12/30',
    cvv: '999',
  },
} as const

export function passesLuhn(digits: string): boolean {
  let sum = 0
  let double = false
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number.parseInt(digits[i] ?? '0', 10)
    if (double) {
      digit *= 2
      if (digit > 9) digit -= 9
    }
    sum += digit
    double = !double
  }
  return sum % 10 === 0
}

export function inferCardBrand(digits: string): string {
  if (/^4/.test(digits)) return 'Visa'
  if (/^(5[1-5]|2[2-7])/.test(digits)) return 'Mastercard'
  if (/^3[47]/.test(digits)) return 'Amex'
  if (/^(4011|4312|4389|4514|4576|5041|5066|509|6277|6362|6363|650|6516|6550)/.test(digits)) {
    return 'Elo'
  }
  if (/^(606282|3841)/.test(digits)) return 'Hipercard'
  return 'Cartao'
}

export interface SandboxCardTokenResult {
  readonly token: string
  readonly bandeira: string
  readonly ultimosDigitos: string
  readonly simulado: true
}

/**
 * Gera um token efêmero local de cartão para o modo `local_sandbox` (HU-10 acadêmica).
 * Cartões terminados em `0000` ou `4000` geram token de recusa controlada (`tok_sandbox_recusado_*`).
 */
export function buildLocalSandboxCardToken(
  cardDigits: string,
  options?: { readonly forceDecline?: boolean; readonly randomSuffix?: string },
): SandboxCardTokenResult {
  const digits = cardDigits.replace(/\D/g, '')
  const ultimosDigitos = digits.slice(-4).padStart(4, '0')
  const bandeira = inferCardBrand(digits)
  const shouldDecline =
    Boolean(options?.forceDecline) || ultimosDigitos === '0000' || ultimosDigitos === '4000'
  const suffix =
    options?.randomSuffix?.trim() ||
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : String(Date.now()))

  return {
    token: shouldDecline ? `tok_sandbox_recusado_${suffix}` : `tok_sandbox_aprovado_${suffix}`,
    bandeira,
    ultimosDigitos,
    simulado: true,
  }
}
