import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { recommendationService } from '../src/services/recommendationService.ts';
import {
  formatRecommendationOriginLabel,
  formatRecommendationReasons,
} from '../src/utils/recommendation.util.ts';

describe('HU-24 · Serviço e utilitários frontend de recomendações', () => {
  it('consome GET /api/v1/produtos/:id/recomendacoes e preserva origem IA e fallback', async () => {
    const originalFetch = globalThis.fetch;
    const requestedUrls: string[] = [];

    try {
      globalThis.fetch = (async (input: string | URL | Request) => {
        requestedUrls.push(String(input));
        return new Response(
          JSON.stringify({
            produtoId: 'p01',
            origem: 'ia',
            fallback: false,
            modelo: 'origem-recomendador:latest',
            motivoFallback: null,
            total: 1,
            dados: [
              {
                id: 'p02',
                title: 'Cena de forró em barro',
                artisan: 'Mestre Severino',
                hub: 'Alto do Moura',
                technique: 'Cerâmica Figurativa',
                price: 170,
                stock: 3,
                active: true,
                imageUrl: '',
                imageAlt: 'Cena de forró em barro',
                score: 0.94,
                motivos: ['mesma_tecnica', 'comprados_juntos'],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }) as typeof fetch;

      const resposta = await recommendationService.listByProduct('p01', 4);
      assert.equal(resposta.origem, 'ia');
      assert.equal(resposta.fallback, false);
      assert.equal(resposta.dados.length, 1);
      assert.equal(resposta.dados[0]?.id, 'p02');
      assert.match(requestedUrls[0] ?? '', /\/produtos\/p01\/recomendacoes\?limite=4$/);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('formata corretamente o selo de origem e os motivos de recomendação exibidos em ProductDetail', () => {
    assert.equal(formatRecommendationOriginLabel('ia'), 'Recomendado por IA');
    assert.equal(
      formatRecommendationOriginLabel('fallback_academico'),
      'Recomendação (fallback acadêmico)',
    );
    assert.deepEqual(
      formatRecommendationReasons(['mesma_tecnica', 'mesmo_polo', 'comprados_juntos', 'mesma_tecnica']),
      ['Mesma técnica', 'Mesmo polo cultural', 'Comprados juntos'],
    );
    assert.deepEqual(formatRecommendationReasons(undefined), []);
  });
});
