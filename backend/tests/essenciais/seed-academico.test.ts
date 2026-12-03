import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { StubFreteProvider } from '../../src/integrations/stubFrete.provider.js';
import {
  MASSA_ACADEMICA_ORIGEM,
  validarMassaAcademica,
} from '../../src/seeds/academicDemo.data.js';
import { createFreteService } from '../../src/services/frete.service.js';

describe('Massa acadêmica de demonstração (seed-academico)', () => {
  it('atende todos os invariantes de 2 ateliês, CEPs distintos, preços realistas, estoque, fotos e compatibilidade multi-origem', async () => {
    const validacao = validarMassaAcademica(MASSA_ACADEMICA_ORIGEM);
    assert.equal(validacao.valido, true, validacao.erros.join('; '));
    assert.equal(MASSA_ACADEMICA_ORIGEM.atelies.length, 2);
    assert.equal(MASSA_ACADEMICA_ORIGEM.pecas.length, 6);

    // Valida compatibilidade direta com cotação multi-origem (StubFreteProvider)
    const ateliePorId = new Map(MASSA_ACADEMICA_ORIGEM.atelies.map((a) => [a.atelieId, a]));
    const pecaAtelie1 = MASSA_ACADEMICA_ORIGEM.pecas.find(
      (p) => p.atelieId === MASSA_ACADEMICA_ORIGEM.atelies[0]!.atelieId,
    )!;
    const pecaAtelie2 = MASSA_ACADEMICA_ORIGEM.pecas.find(
      (p) => p.atelieId === MASSA_ACADEMICA_ORIGEM.atelies[1]!.atelieId,
    )!;

    const freteService = createFreteService(new StubFreteProvider());
    const cotacao = await freteService.cotarMultiOrigem(
      [pecaAtelie1, pecaAtelie2].map((p) => {
        const atelie = ateliePorId.get(p.atelieId)!;
        return {
          pecaId: p.id,
          titulo: p.titulo,
          quantidade: 1,
          cubagem: {
            pesoGramas: p.pesoGramas,
            comprimentoCm: p.comprimentoCm,
            larguraCm: p.larguraCm,
            alturaCm: p.alturaCm,
          },
          atelieId: atelie.atelieId,
          atelieNome: atelie.nomeFantasia,
          poloCultural: atelie.poloCultural,
          cepOrigem: atelie.enderecoOrigem.cep,
        };
      }),
      MASSA_ACADEMICA_ORIGEM.compradorDemo.enderecos[0]!.cep,
    );

    assert.equal(cotacao.fretesPorOrigem.length, 2);
    assert.ok(cotacao.valorTotalFrete > 0);
  });

  it('rejeita massa inválida com apenas 1 ateliê ou preço irreal', () => {
    const invalida = validarMassaAcademica({
      ...MASSA_ACADEMICA_ORIGEM,
      atelies: [MASSA_ACADEMICA_ORIGEM.atelies[0]!],
    });
    assert.equal(invalida.valido, false);
    assert.ok(invalida.erros.length > 0);
  });
});
