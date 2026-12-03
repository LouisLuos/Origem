/**
 * Utilitários puros da Recuperação Segura de Senha (HU-02) no frontend.
 * Centraliza validação de e-mail, formato de token descartável e critérios da nova senha.
 */

export const RECOVERY_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/

export const passwordRequirements = [
  { label: 'Ao menos 8 caracteres', test: (value: string) => value.length >= 8 },
  { label: 'Uma letra maiúscula', test: (value: string) => /[A-Z]/.test(value) },
  { label: 'Um número', test: (value: string) => /\d/.test(value) },
  { label: 'Um símbolo', test: (value: string) => /[^A-Za-z0-9]/.test(value) },
] as const

export function validateRecoveryEmail(email: string): string | null {
  if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
    return 'Informe um e-mail válido.'
  }
  return null
}

export function isValidRecoveryTokenFormat(token: string): boolean {
  return RECOVERY_TOKEN_PATTERN.test(token)
}

export function validatePasswordResetForm(password: string, confirmation: string): string | null {
  const unmet = passwordRequirements.filter((requirement) => !requirement.test(password))
  if (unmet.length > 0) {
    return 'A nova senha ainda não atende a todos os requisitos.'
  }
  if (password !== confirmation) {
    return 'As senhas não conferem.'
  }
  return null
}

/**
 * Resolve o caminho relativo `/redefinir-senha?token=...` a partir de um link simulado sandbox.
 */
export function extractRelativeResetPath(input: {
  readonly caminhoRelativo?: string
  readonly urlRedefinicao?: string
  readonly token?: string
}): string | null {
  if (input.caminhoRelativo && input.caminhoRelativo.startsWith('/redefinir-senha?token=')) {
    return input.caminhoRelativo
  }
  if (input.token && isValidRecoveryTokenFormat(input.token)) {
    return `/redefinir-senha?token=${encodeURIComponent(input.token)}`
  }
  if (input.urlRedefinicao) {
    try {
      const parsed = new URL(input.urlRedefinicao)
      const token = parsed.searchParams.get('token') ?? ''
      if (isValidRecoveryTokenFormat(token)) {
        return `/redefinir-senha?token=${encodeURIComponent(token)}`
      }
    } catch {
      return null
    }
  }
  return null
}
