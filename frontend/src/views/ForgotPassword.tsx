'use client'

import { useState } from 'react'
import type { FormEvent } from 'react'
import Link from 'next/link'
import { Copy, Check, MailCheck, ShieldAlert } from 'lucide-react'
import { Badge, Button, ButtonLink, Container, Input } from '@/design-system'
import {
  passwordRecoveryService,
  type SandboxRecoveryLookupResponse,
} from '@/services/passwordRecoveryService'
import { errorMessage } from '@/utils/errors'
import {
  extractRelativeResetPath,
  validateRecoveryEmail,
} from '@/utils/passwordRecovery.util'

const SANDBOX_PREVIEW_ENABLED =
  process.env.NODE_ENV !== 'production' &&
  process.env.NEXT_PUBLIC_PASSWORD_RECOVERY_SANDBOX !== 'false'

export function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [sentMessage, setSentMessage] = useState<string | null>(null)
  const [sandboxPreview, setSandboxPreview] = useState<SandboxRecoveryLookupResponse | null>(null)
  const [copiedToken, setCopiedToken] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const validationError = validateRecoveryEmail(email)
    if (validationError) return setError(validationError)

    setError(null)
    setSandboxPreview(null)
    setCopiedToken(false)
    setIsSubmitting(true)
    try {
      const message = await passwordRecoveryService.requestReset(email)
      setSentMessage(message)

      if (SANDBOX_PREVIEW_ENABLED) {
        const preview = await passwordRecoveryService.getSandboxLastLink(email)
        if (preview?.simulado && preview.envio) {
          setSandboxPreview(preview)
        }
      }
    } catch (reason) {
      setError(errorMessage(reason, 'Não foi possível solicitar a recuperação de senha.'))
    } finally {
      setIsSubmitting(false)
    }
  }

  const sandboxResetPath = sandboxPreview?.envio
    ? extractRelativeResetPath(sandboxPreview.envio)
    : null

  const handleCopyToken = async () => {
    const token = sandboxPreview?.envio?.token
    if (!token || typeof navigator === 'undefined' || !navigator.clipboard) return
    try {
      await navigator.clipboard.writeText(token)
      setCopiedToken(true)
    } catch {
      // Ignora indisponibilidade de clipboard no navegador
    }
  }

  return (
    <main id="main-content" className="pb-16 pt-24 sm:pb-24 sm:pt-28">
      <Container className="max-w-md">
        <h1 className="pb-2 text-2xl font-semibold text-ink sm:text-3xl">Recuperar senha</h1>

        {sentMessage ? (
          <div className="flex flex-col gap-4 pt-4">
            <div role="status" className="flex items-start gap-3 border border-border bg-surface p-4">
              <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-oliva-600" aria-hidden="true" />
              <div className="flex flex-col gap-1 text-sm">
                <p className="font-medium text-ink">{sentMessage}</p>
                <p className="text-ink-soft">
                  O link vale por 30 minutos. Se não encontrar o e-mail, confira a caixa de spam.
                </p>
              </div>
            </div>

            {SANDBOX_PREVIEW_ENABLED && sandboxPreview?.envio && sandboxResetPath && (
              <div
                role="region"
                aria-label="Simulação acadêmica de link de recuperação"
                className="flex flex-col gap-3 border border-terracota/40 bg-aubergine-400/10 p-4 text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                    <ShieldAlert className="h-4 w-4 text-terracota-600" aria-hidden="true" />
                    Link simulado (Sandbox Acadêmico)
                  </span>
                  <Badge tone="neutral">Sem envio real</Badge>
                </div>
                <p className="text-xs text-ink-soft">{sandboxPreview.aviso}</p>
                <div className="flex flex-col gap-1 border border-border bg-surface p-2.5 text-xs">
                  <span className="text-ink-soft">Token descartável (uso único · 30 min):</span>
                  <code className="break-all font-mono text-ink">{sandboxPreview.envio.token}</code>
                </div>
                <div className="flex flex-wrap gap-2">
                  <ButtonLink href={sandboxResetPath} variant="primary" size="sm">
                    Abrir tela de redefinição
                  </ButtonLink>
                  <Button type="button" variant="outline" size="sm" onClick={() => void handleCopyToken()}>
                    {copiedToken ? (
                      <>
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        Token copiado
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        Copiar token
                      </>
                    )}
                  </Button>
                </div>
              </div>
            )}

            <Link href="/entrar" className="text-sm font-medium text-terracota-600 underline-offset-4 hover:underline">
              Voltar para entrar
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4 pt-4">
            <p className="text-sm text-ink-soft">
              Informe o e-mail da sua conta. Enviaremos um link para você criar uma nova senha.
            </p>
            <Input
              label="E-mail"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              placeholder="maria@email.com"
              required
              className="py-2.5"
            />
            {error && (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            )}
            <Button type="submit" variant="primary" size="lg" disabled={isSubmitting} aria-busy={isSubmitting}>
              {isSubmitting ? 'Enviando…' : 'Enviar link de recuperação'}
            </Button>
            <Link href="/entrar" className="text-sm font-medium text-terracota-600 underline-offset-4 hover:underline">
              Lembrei a senha
            </Link>
          </form>
        )}
      </Container>
    </main>
  )
}
