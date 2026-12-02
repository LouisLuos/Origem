'use client'

import { useEffect, useState } from 'react'
import { Banknote, Clock, Lock, RefreshCw } from 'lucide-react'
import { Badge, Button, currency } from '@/design-system'
import {
  repassePixService,
  repassePixStatusLabels,
  type ExtratoRepassesAtelie,
  type StatusRepassePix,
} from '@/services/repassePixService'

const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' })

function statusBadgeTone(status: StatusRepassePix): 'oliva' | 'terracota' | 'aubergine' | 'neutral' {
  if (status === 'LIQUIDADO_PIX') return 'oliva'
  if (status === 'CONGELADO_POR_DISPUTA') return 'terracota'
  if (status === 'RETIDO_EM_CUSTODIA') return 'aubergine'
  return 'neutral'
}

export function RepassesPixExtratoSection({ atelieId }: { readonly atelieId: string }) {
  const [extrato, setExtrato] = useState<ExtratoRepassesAtelie | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  async function carregar() {
    setLoading(true)
    setError(null)
    try {
      setExtrato(await repassePixService.listarExtratoAtelie(atelieId))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar extrato de repasses.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void carregar()
  }, [atelieId])

  return (
    <section
      aria-labelledby="extrato-repasses-title"
      className="mt-8 border border-border bg-surface p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
        <div className="flex items-center gap-2">
          <Banknote className="h-5 w-5 text-terracota-600" aria-hidden="true" />
          <h2
            id="extrato-repasses-title"
            className="text-sm font-semibold uppercase tracking-widest text-ink"
          >
            Extrato financeiro de repasses Pix (Custódia D+7)
          </h2>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => void carregar()}>
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Atualizar
        </Button>
      </div>

      <p className="pb-5 text-sm text-ink-soft">
        Os valores líquidos das vendas ficam retidos em custódia preventiva por{' '}
        <strong className="text-ink">7 dias corridos após a entrega</strong> (garantia legal CDC) e
        são transferidos automaticamente via Pix com código End-to-End do BACEN.
      </p>

      {loading ? (
        <p className="text-sm text-ink-soft">Carregando extrato financeiro…</p>
      ) : error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : !extrato ? null : (
        <div className="flex flex-col gap-6">
          <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="border border-border bg-surface-muted/40 p-4">
              <dt className="flex items-center gap-1.5 text-xs uppercase tracking-wider text-ink-soft">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                Retido em custódia
              </dt>
              <dd className="pt-1 text-xl font-semibold text-ink">
                {currency.format(extrato.resumo.totalRetidoCustodia)}
              </dd>
            </div>
            <div className="border border-border bg-surface-muted/40 p-4">
              <dt className="flex items-center gap-1.5 text-xs uppercase tracking-wider text-ink-soft">
                <Lock className="h-3.5 w-3.5 text-terracota-600" aria-hidden="true" />
                Congelado (disputas)
              </dt>
              <dd className="pt-1 text-xl font-semibold text-ink">
                {currency.format(extrato.resumo.totalCongeladoDisputa)}
              </dd>
            </div>
            <div className="border border-border bg-surface-muted/40 p-4">
              <dt className="text-xs uppercase tracking-wider text-ink-soft">Liquidado via Pix</dt>
              <dd className="pt-1 text-xl font-semibold text-oliva-600">
                {currency.format(extrato.resumo.totalLiquidadoPix)}
              </dd>
            </div>
            <div className="border border-border bg-surface-muted/40 p-4">
              <dt className="text-xs uppercase tracking-wider text-ink-soft">Comissão Origem</dt>
              <dd className="pt-1 text-xl font-semibold text-ink-soft">
                {currency.format(extrato.resumo.totalComissaoPlataforma)}
              </dd>
            </div>
          </dl>

          {extrato.itens.length === 0 ? (
            <p className="border border-dashed border-border py-8 text-center text-sm text-ink-soft">
              Nenhum repasse Pix registrado para este ateliê ainda.
            </p>
          ) : (
            <div className="overflow-x-auto border border-border">
              <table className="w-full min-w-xl text-left text-sm">
                <caption className="sr-only">Extrato de repasses Pix do ateliê</caption>
                <thead className="border-b border-border bg-surface-muted text-xs uppercase tracking-wider text-ink-soft">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Pedido
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Bruto / Comissão
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Líquido Artesão
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Previsão D+7 / BACEN E2E
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60 text-ink">
                  {extrato.itens.map((item) => (
                    <tr key={item.id}>
                      <td className="px-4 py-3">
                        <span className="font-semibold tracking-wider">{item.codigoPedido}</span>
                        <span className="block text-xs text-ink-soft">
                          Pix ({item.tipoChavePixSnapshot})
                        </span>
                      </td>
                      <td className="px-4 py-3 text-ink-soft">
                        {currency.format(item.valorBrutoPecas)}
                        <span className="block text-xs">
                          − {currency.format(item.valorComissaoPlataforma)} (
                          {item.taxaComissaoPercentual}%)
                        </span>
                      </td>
                      <td className="px-4 py-3 font-semibold">
                        {currency.format(item.valorLiquidoArtesao)}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={statusBadgeTone(item.status)}>
                          {repassePixStatusLabels[item.status]}
                        </Badge>
                        {item.motivoCongelamento && (
                          <span className="block pt-1 text-xs text-danger">
                            {item.motivoCongelamento}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-ink-soft">
                        {item.codigoEndToEndBacen ? (
                          <span className="font-mono text-ink">{item.codigoEndToEndBacen}</span>
                        ) : item.dataPrevisaoLiberacao ? (
                          <span>
                            Liberação prevista:{' '}
                            <strong className="text-ink">
                              {dateFormat.format(new Date(item.dataPrevisaoLiberacao))}
                            </strong>
                          </span>
                        ) : (
                          <span>Aguardando confirmação de entrega</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
