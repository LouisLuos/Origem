import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { StubFreteProvider } from '../../src/integrations/stubFrete.provider.js';
import type { ItemFreteOrigemInput } from '../../src/repositories/contracts/frete.contracts.js';
import { createFreteService } from '../../src/services/frete.service.js';

const itensMultiOrigem: ItemFreteOrigemInput[] = [
  {
    pecaId: '11111111-1111-4111-8111-111111111111',
    titulo: 'Boneco de Barro Vitalino',
    quantidade: 1,
    cubagem: { pesoGramas: 900, comprimentoCm: 20, larguraCm: 15, alturaCm: 25 },
    atelieId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    atelieNome: 'Ateliê Alto do Moura',
    poloCultural: 'Caruaru',
    cepOrigem: '55040000',
  },
  {
    pecaId: '22222222-2222-4222-8222-222222222222',
    titulo: 'Jarra de Cerâmica Utilitária',
    quantidade: 2,
    cubagem: { pesoGramas: 1200, comprimentoCm: 24, larguraCm: 18, alturaCm: 28 },
    atelieId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    atelieNome: 'Oficina de Tracunhaém',
    poloCultural: 'Tracunhaém',
    cepOrigem: '55805000',
  },
];

describe('HU-11 (Escopo Acadêmico) · StubFreteProvider determinístico e recálculo multi-origem', () => {
  it('calcula frete determinístico diferenciando PE intra-estadual, Nordeste regional e fora do NE', async () => {
    const provider = new StubFreteProvider();
    assert.equal(provider.nome, 'stub_local');
    assert.equal(provider.configurado, true);

    const cubagem = { pesoGramas: 1000, comprimentoCm: 20, larguraCm: 20, alturaCm: 15 };
    const peMesmaFaixa = await provider.cotar({ cepOrigem: '55040000', cepDestino: '55010000', cubagem });
    const peOutraFaixa = await provider.cotar({ cepOrigem: '55040000', cepDestino: '50030230', cubagem });
    const nordesteSalvador = await provider.cotar({ cepOrigem: '55040000', cepDestino: '40020000', cubagem });
    const saoPaulo = await provider.cotar({ cepOrigem: '55040000', cepDestino: '01310100', cubagem });

    // Determinismo
    const repetido = await provider.cotar({ cepOrigem: '55040000', cepDestino: '01310100', cubagem });
    assert.deepEqual(repetido, saoPaulo);

    // Progressão de prazo e custo conforme faixa regional
    assert.equal(peMesmaFaixa.prazoEstimadoDias, 2);
    assert.equal(peOutraFaixa.prazoEstimadoDias, 3);
    assert.equal(nordesteSalvador.prazoEstimadoDias, 5);
    assert.equal(saoPaulo.prazoEstimadoDias, 8);
    assert.ok(peOutraFaixa.valorBrl < nordesteSalvador.valorBrl);
    assert.ok(nordesteSalvador.valorBrl < saoPaulo.valorBrl);
  });

  it('recalcula frete multi-origem por ateliê ao trocar o CEP de destino (PE -> SP)', async () => {
    const freteService = createFreteService(new StubFreteProvider());

    const cotacaoRecife = await freteService.cotarMultiOrigem(itensMultiOrigem, '50030-230');
    const cotacaoSaoPaulo = await freteService.cotarMultiOrigem(itensMultiOrigem, '01310-100');

    assert.equal(cotacaoRecife.fretesPorOrigem.length, 2);
    assert.equal(cotacaoSaoPaulo.fretesPorOrigem.length, 2);
    assert.equal(cotacaoRecife.cepDestino, '50030230');
    assert.equal(cotacaoSaoPaulo.cepDestino, '01310100');

    // Cada origem deve ter sido recalculada com valor maior para SP do que para Recife/PE
    for (const origemSp of cotacaoSaoPaulo.fretesPorOrigem) {
      const origemPe = cotacaoRecife.fretesPorOrigem.find((o) => o.atelieId === origemSp.atelieId);
      assert.ok(origemPe, 'Origem correspondente deve existir em ambas as cotações');
      assert.ok(origemSp.valorBrl > origemPe.valorBrl);
      assert.ok(origemSp.prazoEstimadoDias > origemPe.prazoEstimadoDias);
    }

    assert.ok(cotacaoSaoPaulo.valorTotalFrete > cotacaoRecife.valorTotalFrete);
    assert.ok(cotacaoSaoPaulo.valorTotalFreteCentavos > cotacaoRecife.valorTotalFreteCentavos);
  });
});
