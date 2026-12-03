/**
 * Utilitários puros para exibição de recomendações da API (HU-24 / ia-recomendador).
 */

export type RecommendationSource = 'servico_ia_bentoml' | 'fallback_academico_backend'

const REASON_LABELS: Record<string, string> = {
  mesma_tecnica: 'Mesma técnica',
  mesmo_polo: 'Mesmo polo cultural',
  comprados_juntos: 'Comprados juntos',
  faixa_preco_similar: 'Faixa de preço similar',
}

export function formatRecommendationReason(reason: string): string {
  return REASON_LABELS[reason] ?? reason.replace(/_/g, ' ')
}

export function formatRecommendationReasons(reasons: readonly string[] | undefined): string[] {
  if (!reasons || reasons.length === 0) return []
  return reasons.map(formatRecommendationReason)
}

export function getRecommendationSourceBadge(origem: RecommendationSource): {
  readonly label: string
  readonly tone: 'oliva' | 'neutral'
} {
  if (origem === 'servico_ia_bentoml') {
    return { label: 'IA Recomendadora (BentoML)', tone: 'oliva' }
  }
  return { label: 'Recomendação assistida (fallback acadêmico)', tone: 'neutral' }
}
