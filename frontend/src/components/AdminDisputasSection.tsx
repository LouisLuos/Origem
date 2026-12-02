'use client'

import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { CheckCircle2, Gavel, ShieldAlert } from 'lucide-react'
import { Badge, Button, currency } from '@/design-system'
import {
  disputaService,
  disputaStatusLabels,
  repasseStatusLabels,
  type DisputaSinistro,
} from '@/services/disputaService'

const dateTimeFormat = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
})

export function AdminDisputasSection() {
  const [disputas, setDisputas] = useState<DisputaSinistro[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [selecionadaId, setSelecionadaId] = useState<string | null>(null)
  const [decisao, setDecisao] = useState<'FAVORAVEL_SEGURO' | 'REJEITADA'>('FAVORAVEL_SEGURO')
  const [embalagemAdequada, setEmbalagemAdequada] = useState(true)
  const [danoTransportadora, setDanoTransportadora] = useState(true)
  const [laudoAdministrativo, setLaudoAdministrativo] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionSuccess, setActionSuccess] = useState<string | null>(null)

  async function carregar() {
    setLoading(true)
    setError(null)
    try {
      const lista = await disputaService.listarTodasAdmin()
      setDisputas(lista)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível carregar os sinistros.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void carregar()
  }, [])

  async function handleArbitrar(event: FormEvent) {
    event.preventDefault()
    if (!selecionadaId) return
    setActionError(null)
    setActionSuccess(null)
    setSubmitting(true)

    try {
      const resolvida = await disputaService.arbitrar(selecionadaId, {
        decisao,
        embalagemAdequada,
        danoTransportadora,
        laudoAdministrativo: laudoAdministrativo.trim(),
      })
      setActionSuccess(
        resolvida.status === 'RESOLVIDA_SEGURO_FAVORAVEL'
          ? `Arbitragem concluída: estorno integral de ${currency.format(resolvida.valorReembolsoComprador ?? 0)} registrado e repasse do artesão descongelado.`
          : 'Arbitragem concluída: sinistro marcado como improcedente.',
      )
      setSelecionadaId(null)
      setLaudoAdministrativo('')
      await carregar()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Falha ao concluir arbitragem.')
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return <p className="text-sm text-ink-soft">Carregando fila de sinistros…</p>
  }

  if (error) {
    return (
      <p role="alert" className="text-sm text-danger">
        {error}
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Gavel className="h-5 w-5 text-terracota-600" aria-hidden="true" />
          <h2 className="text-sm font-semibold uppercase tracking-widest text-ink">
            Arbitragem de sinistros e avarias (HU-15)
          </h2>
        </div>
        <Badge tone="neutral">{disputas.length} registro(s)</Badge>
      </div>

      {actionError && (
        <p role="alert" className="text-sm text-danger">
          {actionError}
        </p>
      )}
      {actionSuccess && (
        <p role="status" className="flex items-center gap-2 text-sm text-oliva-600">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          {actionSuccess}
        </p>
      )}

      {disputas.length === 0 ? (
        <p className="border border-dashed border-border py-10 text-center text-sm text-ink-soft">
          Nenhum sinistro registrado pelos compradores até o momento.
        </p>
      ) : (
        <ul className="flex flex-col gap-4">
          {disputas.map((disputa) => {
            const aberta = disputa.status === 'ABERTA' || disputa.status === 'EM_ANALISE'
            const emEdicao = selecionadaId === disputa.id

            return (
              <li key={disputa.id} className="border border-border bg-surface p-5">
                <div className="flex flex-wrap items-start justify-between gap-3 pb-3">
                  <div>
                    <p className="text-sm font-semibold text-ink">
                      {disputa.codigoPedido} · {disputa.nomeAtelie}
                    </p>
                    <p className="text-xs text-ink-soft">
                      Comprador: {disputa.compradorNome} · Aberta em{' '}
                      {dateTimeFormat.format(new Date(disputa.abertaEm))}
                    </p>
                  </div>
                  <Badge
                    tone={
                      disputa.status === 'RESOLVIDA_SEGURO_FAVORAVEL'
                        ? 'oliva'
                        : disputa.status === 'RESOLVIDA_REJEITADA'
                          ? 'neutral'
                          : 'terracota'
                    }
                  >
                    {disputaStatusLabels[disputa.status]}
                  </Badge>
                </div>

                <p className="text-sm font-medium text-ink">{disputa.motivo}</p>
                <p className="pt-1 text-sm text-ink-soft">{disputa.descricao}</p>

                <div className="grid gap-3 pt-4 sm:grid-cols-3">
                  {disputa.fotosEvidencia.map((foto, idx) => (
                    <figure key={`${foto.tipo}-${idx}`} className="border border-border p-2">
                      <img
                        src={foto.url}
                        alt={foto.tipo}
                        className="h-28 w-full object-cover"
                      />
                      <figcaption className="pt-1.5 text-xs font-medium text-ink-soft">
                        {foto.tipo}
                      </figcaption>
                    </figure>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 mt-4 text-xs text-ink-soft">
                  <div className="flex flex-wrap gap-4">
                    <span>
                      Valor segurado:{' '}
                      <strong className="text-ink">
                        {currency.format(disputa.valorTotalSubpedido)}
                      </strong>
                    </span>
                    <span>
                      Repasse:{' '}
                      <strong className="text-ink">
                        {repasseStatusLabels[disputa.statusRepasseSubpedido]}
                      </strong>
                    </span>
                  </div>

                  {aberta && !emEdicao && (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        setSelecionadaId(disputa.id)
                        setDecisao('FAVORAVEL_SEGURO')
                        setEmbalagemAdequada(true)
                        setDanoTransportadora(true)
                        setLaudoAdministrativo('')
                        setActionError(null)
                        setActionSuccess(null)
                      }}
                    >
                      <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                      Emitir laudo arbitral
                    </Button>
                  )}
                </div>

                {disputa.laudoAdministrativo && (
                  <div className="mt-4 border-l-2 border-terracota bg-surface-muted/40 p-3 text-sm">
                    <p className="text-xs font-semibold uppercase tracking-wider text-ink">
                      Laudo emitido
                    </p>
                    <p className="pt-1 text-ink-soft">{disputa.laudoAdministrativo}</p>
                    {disputa.referenciaEstornoGateway && (
                      <p className="pt-1 text-xs font-medium text-oliva-600">
                        Estorno integral: {currency.format(disputa.valorReembolsoComprador ?? 0)} ·{' '}
                        {disputa.referenciaEstornoGateway}
                      </p>
                    )}
                  </div>
                )}

                {emEdicao && (
                  <form
                    onSubmit={handleArbitrar}
                    className="mt-4 flex flex-col gap-4 border-t border-border pt-4"
                  >
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="decisao-arbitral" className="text-sm font-medium text-ink">
                        Decisão da arbitragem
                      </label>
                      <select
                        id="decisao-arbitral"
                        value={decisao}
                        onChange={(e) =>
                          setDecisao(e.target.value as 'FAVORAVEL_SEGURO' | 'REJEITADA')
                        }
                        className="border border-border bg-surface px-3 py-2 text-sm text-ink"
                      >
                        <option value="FAVORAVEL_SEGURO">
                          Favorável com seguro (reembolso 100% comprador + libera repasse artesão)
                        </option>
                        <option value="REJEITADA">
                          Rejeitada / improcedente (sem reembolso, retorna à custódia)
                        </option>
                      </select>
                    </div>

                    <div className="flex flex-wrap gap-6 text-sm text-ink">
                      <label className="inline-flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={embalagemAdequada}
                          onChange={(e) => setEmbalagemAdequada(e.target.checked)}
                        />
                        Embalagem adequada comprovada
                      </label>
                      <label className="inline-flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={danoTransportadora}
                          onChange={(e) => setDanoTransportadora(e.target.checked)}
                        />
                        Dano por impacto da transportadora
                      </label>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="laudo-admin" className="text-sm font-medium text-ink">
                        Laudo administrativo
                      </label>
                      <textarea
                        id="laudo-admin"
                        rows={3}
                        required
                        minLength={20}
                        value={laudoAdministrativo}
                        onChange={(e) => setLaudoAdministrativo(e.target.value)}
                        placeholder="Registre o parecer técnico sobre embalagem, evidências fotográficas e cobertura pelo seguro de carga…"
                        className="border border-border bg-surface px-3 py-2 text-sm text-ink"
                      />
                    </div>

                    <div className="flex gap-3">
                      <Button type="submit" variant="primary" size="sm" disabled={submitting}>
                        {submitting ? 'Concluindo…' : 'Concluir arbitragem'}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setSelecionadaId(null)}
                      >
                        Cancelar
                      </Button>
                    </div>
                  </form>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
