'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, Copy, RotateCcw, ShieldCheck } from 'lucide-react'
import { Badge, Button, currency } from '@/design-system'
import { isApiError } from '@/services/api'
import {
  listarMeusSubpedidosDevolucao,
  solicitarDevolucaoArrependimento,
  type StatusDevolucaoCdc,
  type SubpedidoDevolucaoResumo,
} from '@/services/devolucaoService'

const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium' })

function badgeDevolucao(
  status: StatusDevolucaoCdc,
): { label: string; tone: 'terracota' | 'oliva' | 'aubergine' | 'neutral' } {
  switch (status) {
    case 'SOLICITADA_AGUARDANDO_POSTAGEM':
      return { label: 'Aguardando postagem reversa', tone: 'terracota' }
    case 'EM_TRANSITO_REVERSO':
      return { label: 'Em trânsito de retorno', tone: 'aubergine' }
    case 'CONCLUIDA_ESTORNADA':
      return { label: 'Estorno integral concluído (100%)', tone: 'oliva' }
  }
}

export function DevolucaoArrependimentoSection() {
  const [subpedidos, setSubpedidos] = useState<readonly SubpedidoDevolucaoResumo[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [submittingId, setSubmittingId] = useState<string | null>(null)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [observacao, setObservacao] = useState('')
  const [feedback, setFeedback] = useState<{
    subpedidoId: string
    kind: 'success' | 'error'
    message: string
  } | null>(null)
  const [copiedCode, setCopiedCode] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const lista = await listarMeusSubpedidosDevolucao()
      setSubpedidos(lista)
    } catch (err) {
      setLoadError(
        isApiError(err)
          ? err.message
          : 'Não foi possível carregar suas entregas elegíveis para devolução.',
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void carregar()
  }, [carregar])

  const handleConfirmarDesistencia = async (subpedidoId: string) => {
    setSubmittingId(subpedidoId)
    setFeedback(null)
    try {
      const response = await solicitarDevolucaoArrependimento(subpedidoId, observacao)
      setSubpedidos((prev) =>
        prev.map((item) => (item.subpedidoId === subpedidoId ? response.dados : item)),
      )
      setExpandedId(null)
      setObservacao('')
      setFeedback({
        subpedidoId,
        kind: 'success',
        message: response.mensagem,
      })
    } catch (err) {
      setFeedback({
        subpedidoId,
        kind: 'error',
        message: isApiError(err)
          ? err.message
          : 'Não foi possível concluir o pedido de devolução.',
      })
    } finally {
      setSubmittingId(null)
    }
  }

  const handleCopiarCodigo = async (codigo: string) => {
    try {
      await navigator.clipboard.writeText(codigo)
      setCopiedCode(codigo)
      window.setTimeout(() => setCopiedCode((atual) => (atual === codigo ? null : atual)), 2500)
    } catch {
      // Ambiente sem permissão de área de transferência: usuário pode copiar manualmente.
    }
  }

  const relevantes = subpedidos.filter(
    (s) => s.statusLogistico === 'ENTREGUE' || s.devolucao !== null,
  )

  return (
    <section
      aria-labelledby="devolucoes-cdc-title"
      className="border border-border bg-surface p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-terracota-600">
            CDC Art. 49 · Direito de Arrependimento
          </p>
          <h2 id="devolucoes-cdc-title" className="pt-1 text-lg font-semibold text-ink">
            Devolução por desistência em até 7 dias corridos
          </h2>
          <p className="pt-1 text-sm text-ink-soft">
            Aprovação automática com código de postagem reversa gratuito dos Correios, sem
            necessidade de justificativa, para entregas realizadas há até 7 dias corridos.
          </p>
        </div>
        <Badge tone="oliva">Postagem reversa gratuita</Badge>
      </div>

      {loading ? (
        <p className="py-4 text-sm text-ink-soft">Verificando entregas elegíveis…</p>
      ) : loadError ? (
        <p role="alert" className="py-2 text-sm text-danger">
          {loadError}
        </p>
      ) : relevantes.length === 0 ? (
        <p className="border border-dashed border-border p-4 text-sm text-ink-soft">
          Nenhuma entrega concluída encontrada no momento. Assim que um subpedido for entregue, a
          opção de devolução por desistência (7 dias) ficará disponível aqui.
        </p>
      ) : (
        <ul className="flex flex-col gap-4">
          {relevantes.map((item) => {
            const dev = item.devolucao
            const devBadge = dev ? badgeDevolucao(dev.status) : null
            const estaExpandido = expandedId === item.subpedidoId
            const feedbackItem =
              feedback?.subpedidoId === item.subpedidoId ? feedback : null

            return (
              <li
                key={item.subpedidoId}
                className="flex flex-col gap-3 border border-border bg-surface-muted/40 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-ink">{item.atelieNome}</p>
                    <p className="text-xs text-ink-soft">
                      Total do subpedido: {currency.format(item.valorTotalSubpedido)}
                      {item.dataEntrega
                        ? ` · Entregue em ${dateFormat.format(new Date(item.dataEntrega))}`
                        : ''}
                    </p>
                    {item.itens.length > 0 && (
                      <p className="pt-1 text-xs text-ink-soft">
                        {item.itens
                          .map((peca) => `${peca.quantidade}x ${peca.tituloHistorico}`)
                          .join(' · ')}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {devBadge ? (
                      <Badge tone={devBadge.tone}>{devBadge.label}</Badge>
                    ) : item.elegivelArrependimento ? (
                      <Badge tone="oliva">
                        Dentro do prazo ({item.diasRestantesArrependimento ?? 0} dia(s) restante(s))
                      </Badge>
                    ) : (
                      <Badge tone="neutral">Prazo de 7 dias expirado</Badge>
                    )}
                  </div>
                </div>

                {dev ? (
                  <div className="flex flex-col gap-2 border border-border bg-surface p-3 text-sm">
                    {dev.codigoPostagemReversa && (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-medium uppercase tracking-wider text-ink-soft">
                            Código de postagem reversa ({dev.transportadora} · Custo R$ 0,00)
                          </p>
                          <p className="font-mono text-base font-semibold tracking-wider text-ink">
                            {dev.codigoPostagemReversa}
                          </p>
                          {dev.prazoPostagemReversaEm && (
                            <p className="text-xs text-ink-soft">
                              Postar até {dateFormat.format(new Date(dev.prazoPostagemReversaEm))}
                            </p>
                          )}
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void handleCopiarCodigo(dev.codigoPostagemReversa!)}
                        >
                          {copiedCode === dev.codigoPostagemReversa ? (
                            <>
                              <Check className="h-4 w-4" aria-hidden="true" />
                              Copiado
                            </>
                          ) : (
                            <>
                              <Copy className="h-4 w-4" aria-hidden="true" />
                              Copiar código
                            </>
                          )}
                        </Button>
                      </div>
                    )}

                    {dev.status === 'SOLICITADA_AGUARDANDO_POSTAGEM' && (
                      <div className="border-t border-border pt-2 text-xs text-ink-soft">
                        <p className="font-medium uppercase tracking-wider">
                          Como embalar e postar
                        </p>
                        <ol className="list-decimal pt-1 pl-4">
                          <li>
                            Embale a peça com proteção interna (plástico-bolha, papel ou
                            isopor), sobretudo se for frágil, preferencialmente na embalagem
                            original.
                          </li>
                          <li>Feche e lacre bem a caixa.</li>
                          <li>
                            Leve o pacote a uma agência dos Correios e informe o código de postagem
                            reversa — não há cobrança.
                          </li>
                        </ol>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 text-xs text-ink-soft">
                      <ShieldCheck className="h-4 w-4 text-oliva-600" aria-hidden="true" />
                      {dev.repasseArtesaoCancelado ? (
                        <span>
                          Retorno físico confirmado ({dev.codigoRastreioReverso}). Estorno integral
                          de{' '}
                          <strong className="text-ink">
                            {currency.format(dev.valorEstornoIntegral ?? item.valorTotalSubpedido)}
                          </strong>{' '}
                          processado (ref. {dev.referenciaEstorno}) e repasse ao artesão cancelado
                          definitivamente.
                        </span>
                      ) : (
                        <span>
                          Repasse ao artesão congelado automaticamente até a confirmação do retorno
                          físico íntegro da peça para liberação do estorno integral (100%).
                        </span>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="text-xs text-ink-soft">
                        {item.elegivelArrependimento
                          ? `Você pode devolver sem custo até ${
                              item.prazoLimiteArrependimentoEm
                                ? dateFormat.format(new Date(item.prazoLimiteArrependimentoEm))
                                : '7 dias após a entrega'
                            }.`
                          : item.motivoInelegibilidade}
                      </p>

                      <Button
                        type="button"
                        variant={item.elegivelArrependimento ? 'outline' : 'ghost'}
                        size="sm"
                        disabled={!item.elegivelArrependimento || submittingId === item.subpedidoId}
                        onClick={() =>
                          setExpandedId((atual) =>
                            atual === item.subpedidoId ? null : item.subpedidoId,
                          )
                        }
                      >
                        <RotateCcw className="h-4 w-4" aria-hidden="true" />
                        Devolver por Desistência
                      </Button>
                    </div>

                    {estaExpandido && item.elegivelArrependimento && (
                      <div className="flex flex-col gap-3 border border-border bg-surface p-4">
                        <p className="text-xs text-ink-soft">
                          Pelo Art. 49 do CDC, a aprovação é imediata e o código de postagem
                          reversa dos Correios é gratuito. Se desejar, adicione uma observação
                          opcional:
                        </p>
                        <textarea
                          value={observacao}
                          onChange={(e) => setObservacao(e.target.value)}
                          maxLength={500}
                          rows={2}
                          placeholder="Observação opcional (não é obrigatório justificar)"
                          className="w-full border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-terracota-600 focus:outline-none"
                        />
                        <div className="flex flex-wrap justify-end gap-2">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setExpandedId(null)
                              setObservacao('')
                            }}
                          >
                            Cancelar
                          </Button>
                          <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            disabled={submittingId === item.subpedidoId}
                            onClick={() => void handleConfirmarDesistencia(item.subpedidoId)}
                          >
                            {submittingId === item.subpedidoId
                              ? 'Gerando código reverso…'
                              : 'Confirmar devolução gratuita'}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {feedbackItem && (
                  <p
                    role={feedbackItem.kind === 'error' ? 'alert' : 'status'}
                    className={
                      feedbackItem.kind === 'error'
                        ? 'text-xs text-danger'
                        : 'text-xs text-oliva-600'
                    }
                  >
                    {feedbackItem.message}
                  </p>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
