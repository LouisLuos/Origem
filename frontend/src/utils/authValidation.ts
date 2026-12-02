import type { RegistrationData } from '@/services/authService'

const EMAIL_PATTERN = /^\S+@\S+\.\S+$/

function isStrongPassword(password: string) {
  return password.length >= 8 && /[A-Z]/.test(password) && /\d/.test(password) && /[^A-Za-z0-9]/.test(password)
}

/** Retorna a mensagem do primeiro campo inválido do login, ou `null` se o formulário estiver válido. */
export function validateLogin(email: string, password: string): string | null {
  if (!EMAIL_PATTERN.test(email)) return 'E-mail inválido.'
  if (password.length === 0) return 'Informe sua senha.'
  return null
}

/** Retorna a mensagem do primeiro campo inválido do cadastro, ou `null` se o formulário estiver válido. */
export function validateRegistration({ name, email, cpfCnpj, whatsapp, password }: RegistrationData): string | null {
  if (!name.trim()) return 'Informe seu nome.'
  if (!EMAIL_PATTERN.test(email)) return 'E-mail inválido.'
  const document = cpfCnpj.replace(/[^0-9A-Z]/gi, '')
  if (document.length !== 11 && document.length !== 14) return 'Informe um CPF ou CNPJ válido.'
  const phoneDigits = whatsapp.replace(/\D/g, '')
  if (phoneDigits.length !== 10 && phoneDigits.length !== 11) return 'Informe um WhatsApp com DDD.'
  if (!isStrongPassword(password)) {
    return 'A senha deve ter ao menos 8 caracteres, uma letra maiúscula, um número e um símbolo.'
  }
  return null
}
