import { apiRequest } from './api'
import { passwordRequirements } from '@/utils/passwordRecovery.util'

export { passwordRequirements }

export interface SandboxRecoveryDispatch {
  readonly simulado: true
  readonly modo: 'local_sandbox'
  readonly recuperacaoId: string
  readonly emailDestinatario: string
  readonly assunto: string
  readonly urlRedefinicao: string
  readonly caminhoRelativo: string
  readonly token: string
  readonly validadeMinutos: number
  readonly geradoEm: string
  readonly expiraEm: string
}

export interface SandboxRecoveryLookupResponse {
  readonly simulado: true
  readonly ambiente: 'sandbox'
  readonly aviso: string
  readonly envio: SandboxRecoveryDispatch | null
}

/** Recuperação de senha (HU-02). */
export const passwordRecoveryService = {
  async requestReset(email: string): Promise<string> {
    const { mensagem } = await apiRequest<{ mensagem: string }>(
      '/auth/forgot-password',
      { method: 'POST', body: JSON.stringify({ email: email.trim() }) },
      'Não foi possível solicitar a recuperação de senha.',
    )
    return mensagem
  },

  async resetPassword(token: string, password: string): Promise<string> {
    const { mensagem } = await apiRequest<{ mensagem: string }>(
      '/auth/reset-password',
      { method: 'POST', body: JSON.stringify({ token, password }) },
      'Não foi possível redefinir a senha.',
    )
    return mensagem
  },

  /**
   * Consulta estritamente acadêmica/sandbox: obtém o último link simulado quando o backend
   * está em `EMAIL_PROVIDER=local_sandbox` fora de produção. Retorna `null` em produção ou quando desativado.
   */
  async getSandboxLastLink(email: string): Promise<SandboxRecoveryLookupResponse | null> {
    try {
      return await apiRequest<SandboxRecoveryLookupResponse>(
        `/auth/sandbox/recuperacao-ultimo-link?email=${encodeURIComponent(email.trim())}`,
        {},
        'Simulação sandbox indisponível.',
      )
    } catch {
      return null
    }
  },
}
