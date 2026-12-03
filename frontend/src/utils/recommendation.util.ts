export type RecommendationOrigin = 'ia' | 'fallback_academico'

export const RECOMMENDATION_REASON_LABELS: Record<string, string> = {
  mesma_tecnica: 'Mesma técnica',
  mesmo_polo: 'Mesmo polo cultural',
  comprados_juntos: 'Comprados juntos',
  faixa_preco_similar: 'Faixa de preço semelhante',
  descoberta_catalogo: 'Sugestão do acervo',
}

export function formatRecommendationOriginLabel(origin: RecommendationOrigin): string {
  return origin === 'ia' ? 'Recomendado por IA' : 'Recomendação (fallback acadêmico)'
}

export function formatRecommendationReasons(motivos: readonly string[] | undefined): string[] {
  if (!motivos || motivos.length === 0) return []
  return motivos
    .map((motivo) => RECOMMENDATION_REASON_LABELS[motivo] ?? motivo)
    .filter((label, index, list) => label.length > 0 && list.indexOf(label) === index)
}
