'use client'

import { useEffect, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { AlertTriangle, CheckCircle2, FileText, ShieldAlert, Upload } from 'lucide-react'
import { Badge, Button, Input, currency } from '@/design-system'
import {
  disputaService,
  disputaStatusLabels,
  repasseStatusLabels,
  type DisputaSinistro,
  type SubpedidoElegivelDisputa,
  type TipoFotoEvidencia,
} from '@/services/disputaService'

const dateTimeFormat = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
})

const CAMPOS_FOTOS: readonly { tipo: TipoFotoEvidencia; label: string; dica: string }[] = [
  {
    tipo: 'EMBALAGEM_EXTERNA',
    label: 'Foto da embalagem externa',
    dica: 'Mostre a caixa externa e eventuais amassados ou perfurações.',
  },
  {
    tipo: 'ETIQUETA',
    label: 'Foto da etiqueta de envio',
    dica: 'A etiqueta dos Correios/transportadora precisa estar legível.',
  },
  {
    tipo: 'PECA_DANIFICADA',
    label: 'Foto da peça danificada',
    dica: 'Enquadre claramente a fratura ou dano físico na obra artesanal.',
  },
]

function lerArquivoComoDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(new Error('Falha ao ler a imagem selecionada.'))
    reader.readAsDataURL(file)
  })
}

export function DisputaAvariaSection() {
  const [subpedidos, setSubpedidos] = useState<SubpedidoElegivelDisputa[]>([])
  const [disputas, setDisputas] = useState<DisputaSinistro[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [subpedidoSelecionadoId, setSubpedidoSelecionadoId] = useState<string>('')
  const [motivo, setMotivo] = useState('')
  const [descricao, setDescricao] = useState('')
  const [fotos, setFotos] = useState<Record<TipoFotoEvidencia, string>>({
    EMBALAGEM_EXTERNA: '',
    ETIQUETA: '',
    PECA_DANIFICADA: '',
  })
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null)

  async function carregar() {
    setLoading(true)
    setLoadError(null)
    try {
      const [listaSubpedidos, listaDisputas] = await Promise.all([
        disputaService.listarSubpedidosElegiveis(),
        disputaService.listarMinhasDisputas(),
      ])
      setSubpedidos(listaSubpedidos)
      setDisputas(listaDisputas)
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Erro ao carregar sinistros.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void carregar()
  }, [])

  const subpedidoSelecionado = subpedidos.find((s) => s.id === subpedidoSelecionadoId) ?? null

  async function handleFileChange(tipo: TipoFotoEvidencia, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      const dataUrl = await lerArquivoComoDataUrl(file)
      setFotos((prev) => ({ ...prev, [tipo]: dataUrl }))
      setSubmitError(null)
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Não foi possível ler a imagem.')
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setSubmitError(null)
    setSubmitSuccess(null)

    if (!subpedidoSelecionado) {
      setSubmitError('Selecione o subpedido avariado.')
      return
    }
    if (!subpedidoSelecionado.elegivelAvaria48h) {
      setSubmitError(
        subpedidoSelecionado.motivoInelegibilidade ??
          'Prazo de 48h para sinistro de transporte expirado',
      )
      return
    }
    if (!fotos.EMBALAGEM_EXTERNA || !fotos.ETIQUETA || !fotos.PECA_DANIFICADA) {
      setSubmitError(
        'Anexe as 3 fotos obrigatórias: embalagem externa, etiqueta e peça danificada.',
      )
      return
    }

    setSubmitting(true)
    try {
      await disputaService.abrirDisputa({
        subpedidoId: subpedidoSelecionado.id,
        motivo: motivo.trim(),
        descricao: descricao.trim(),
        fotosEvidencia: [
          { tipo: 'EMBALAGEM_EXTERNA', url: fotos.EMBALAGEM_EXTERNA },
          { tipo: 'ETIQUETA', url: fotos.ETIQUETA },
          { tipo: 'PECA_DANIFICADA', url: fotos.PECA_DANIFICADA },
        ],
      })
      setSubmitSuccess(
        'Sinistro registrado! O subpedido foi alterado para EM_DISPUTA e o repasse Pix foi congelado para arbitragem.',
      )
      setMotivo('')
      setDescricao('')
      setSubpedidoSelecionadoId('')
      setFotos({ EMBALAGEM_EXTERNA: '', ETIQUETA: '', PECA_DANIFICADA: '' })
      await carregar()
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Falha ao abrir sinistro de avaria.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section
      aria-labelledby="disputas-avaria-title"
      className="border border-border bg-surface p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-5 w-5 text-terracota-600" aria-hidden="true" />
          <h2
            id="disputas-avaria-title"
            className="text-sm font-semibold uppercase tracking-widest text-ink"
          >
            Sinistros e avarias em transporte (prazo de 48h)
          </h2>
        </div>
        <Badge tone="neutral">Seguro de carga · HU-15</Badge>
      </div>

      <p className="pb-5 text-sm text-ink-soft">
        Recebeu uma peça frágil danificada no transporte? Você tem até{' '}
        <strong className="text-ink">48 horas corridas após a entrega</strong> para anexar fotos da
        embalagem externa, da etiqueta e da peça avariada. O repasse Pix é congelado imediatamente
        até o laudo administrativo.
      </p>

      {loading ? (
        <p className="text-sm text-ink-soft">Carregando subpedidos e sinistros…</p>
      ) : loadError ? (
        <p role="alert" className="text-sm text-danger">
          {loadError}
        </p>
      ) : (
        <div className="flex flex-col gap-8">
          {/* Formulário de abertura de avaria */}
          <form onSubmit={handleSubmit} className="flex flex-col gap-4 border-t border-border pt-5">
            <h3 className="text-xs font-semibold uppercase tracking-widest text-ink">
              Registrar nova avaria física
            </h3>

            {subpedidos.length === 0 ? (
              <p className="text-sm text-ink-soft">
                Você ainda não possui subpedidos vinculados à sua conta.
              </p>
            ) : (
              <>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="subpedido-avaria" className="text-sm font-medium text-ink">
                    Subpedido / Ateliê
                  </label>
                  <select
                    id="subpedido-avaria"
                    value={subpedidoSelecionadoId}
                    onChange={(e) => {
                      setSubpedidoSelecionadoId(e.target.value)
                      setSubmitError(null)
                      setSubmitSuccess(null)
                    }}
                    className="border border-border bg-surface px-3 py-2.5 text-sm text-ink"
                  >
                    <option value="">Selecione um subpedido…</option>
                    {subpedidos.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {sub.codigoPedido} · {sub.nomeAtelie} ({currency.format(sub.valorTotalSubpedido)}) —{' '}
                        {sub.statusLogistico}
                      </option>
                    ))}
                  </select>
                </div>

                {subpedidoSelecionado && !subpedidoSelecionado.elegivelAvaria48h && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 border border-danger/40 bg-danger/5 p-3 text-sm text-danger"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{subpedidoSelecionado.motivoInelegibilidade}</span>
                  </div>
                )}

                {subpedidoSelecionado && subpedidoSelecionado.elegivelAvaria48h && (
                  <>
                    <Input
                      label="Motivo da avaria"
                      placeholder="Ex.: Escultura de cerâmica quebrada por impacto no transporte"
                      value={motivo}
                      onChange={(e) => setMotivo(e.target.value)}
                      required
                      className="py-2.5"
                    />

                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="descricao-avaria" className="text-sm font-medium text-ink">
                        Descrição detalhada do dano
                      </label>
                      <textarea
                        id="descricao-avaria"
                        rows={3}
                        required
                        value={descricao}
                        onChange={(e) => setDescricao(e.target.value)}
                        placeholder="Descreva as condições da caixa externa, da proteção interna e da peça recebida…"
                        className="border border-border bg-surface px-3 py-2 text-sm text-ink"
                      />
                    </div>

                    <div className="grid gap-4 sm:grid-cols-3">
                      {CAMPOS_FOTOS.map(({ tipo, label, dica }) => (
                        <div
                          key={tipo}
                          className="flex flex-col gap-2 border border-dashed border-border p-3"
                        >
                          <span className="text-xs font-semibold text-ink">{label}</span>
                          <span className="text-xs text-ink-soft">{dica}</span>
                          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-terracota-600 hover:underline">
                            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                            {fotos[tipo] ? 'Alterar foto' : 'Anexar imagem'}
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              className="sr-only"
                              onChange={(e) => void handleFileChange(tipo, e)}
                            />
                          </label>
                          {fotos[tipo] && (
                            <img
                              src={fotos[tipo]}
                              alt={label}
                              className="h-24 w-full object-cover border border-border"
                            />
                          )}
                        </div>
                      ))}
                    </div>

                    <Button type="submit" variant="primary" size="md" disabled={submitting}>
                      {submitting ? 'Registrando sinistro…' : 'Registrar avaria e congelar repasse'}
                    </Button>
                  </>
                )}
              </>
            )}

            {submitError && (
              <p role="alert" className="text-sm text-danger">
                {submitError}
              </p>
            )}
            {submitSuccess && (
              <p role="status" className="flex items-center gap-2 text-sm text-oliva-600">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                {submitSuccess}
              </p>
            )}
          </form>

          {/* Visualizador de disputas e laudos arbitrais */}
          <div className="border-t border-border pt-5">
            <h3 className="pb-3 text-xs font-semibold uppercase tracking-widest text-ink">
              Meus sinistros e laudos arbitrais ({disputas.length})
            </h3>

            {disputas.length === 0 ? (
              <p className="text-sm text-ink-soft">Nenhum sinistro registrado até o momento.</p>
            ) : (
              <ul className="flex flex-col gap-4">
                {disputas.map((disputa) => (
                  <li key={disputa.id} className="border border-border bg-surface-muted/40 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
                      <div>
                        <span className="text-sm font-semibold text-ink">
                          {disputa.codigoPedido} · {disputa.nomeAtelie}
                        </span>
                        <span className="block text-xs text-ink-soft">
                          Aberta em {dateTimeFormat.format(new Date(disputa.abertaEm))}
                        </span>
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

                    <div className="flex flex-wrap gap-3 pt-3 text-xs text-ink-soft">
                      <span>
                        Subpedido: <strong className="text-ink">{disputa.statusLogisticoSubpedido}</strong>
                      </span>
                      <span>
                        Repasse Pix:{' '}
                        <strong className="text-ink">
                          {repasseStatusLabels[disputa.statusRepasseSubpedido]}
                        </strong>
                      </span>
                      <span>
                        Valor segurado:{' '}
                        <strong className="text-ink">
                          {currency.format(disputa.valorTotalSubpedido)}
                        </strong>
                      </span>
                    </div>

                    {disputa.laudoAdministrativo && (
                      <div className="mt-4 border-l-2 border-terracota bg-surface p-3 text-sm">
                        <div className="flex items-center gap-1.5 pb-1 text-xs font-semibold uppercase tracking-wider text-ink">
                          <FileText className="h-3.5 w-3.5 text-terracota-600" aria-hidden="true" />
                          Laudo Administrativo
                        </div>
                        <p className="text-ink-soft">{disputa.laudoAdministrativo}</p>
                        {disputa.cobertoPorSeguroCarga && disputa.valorReembolsoComprador !== null && (
                          <p className="pt-2 text-xs font-medium text-oliva-600">
                            Reembolso integral aprovado:{' '}
                            {currency.format(disputa.valorReembolsoComprador)}
                            {disputa.referenciaEstornoGateway
                              ? ` · Protocolo ${disputa.referenciaEstornoGateway}`
                              : ''}
                          </p>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
