import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  formatRecommendationReason,
  formatRecommendationReasons,
  getRecommendationSourceBadge,
} from '../src/utils/recommendation.util.ts';

describe('Recomendação integrada no frontend (ProductDetail)', () => {
  it('formata motivos de recomendação em português legível', () => {
    assert.equal(formatRecommendationReason('mesma_tecnica'), 'Mesma técnica');
    assert.equal(formatRecommendationReason('mesmo_polo'), 'Mesmo polo cultural');
    assert.equal(formatRecommendationReason('comprados_juntos'), 'Comprados juntos');
    assert.deepEqual(
      formatRecommendationReasons(['mesma_tecnica', 'comprados_juntos']),
      ['Mesma técnica', 'Comprados juntos'],
    );
    assert.deepEqual(formatRecommendationReasons(undefined), []);
  });

  it('diferencia claramente badge da IA BentoML real versus fallback acadêmico', () => {
    const ia = getRecommendationSourceBadge('servico_ia_bentoml');
    assert.equal(ia.tone, 'oliva');
    assert.match(ia.label, /BentoML/i);

    const fb = getRecommendationSourceBadge('fallback_academico_backend');
    assert.equal(fb.tone, 'neutral');
    assert.match(fb.label, /fallback acadêmico/i);
  });
});
