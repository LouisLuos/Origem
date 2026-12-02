import type {
  CotacaoFrete,
  CotacaoFreteInput,
  ProvedorCotacaoFrete,
} from '../repositories/contracts/frete.contracts.js';

/**
 * Adaptador STUB acadêmico de cotação de frete multi-origem (HU-10).
 * Simula valor e prazo de forma determinística a partir de CEP de origem, CEP de destino e cubagem.
 *
 * ATENÇÃO: Uso estritamente acadêmico/local (proibido em produção).
 * Não consulta Correios nem transportadoras reais.
 */
export class StubFreteProvider implements ProvedorCotacaoFrete {
  public readonly nome = 'stub_local';
  public readonly configurado = true;

  async cotar(dados: CotacaoFreteInput): Promise<CotacaoFrete> {
    const origem = dados.cepOrigem.replace(/\D/g, '');
    const destino = dados.cepDestino.replace(/\D/g, '');

    const { pesoGramas, comprimentoCm, larguraCm, alturaCm } = dados.cubagem;
    // Peso cúbico simplificado (padrão Correios/6000) convertido para gramas
    const pesoCubicoGramas = Math.ceil(((comprimentoCm * larguraCm * alturaCm) / 6000) * 1000);
    const pesoTarifavelKg = Math.max(pesoGramas, pesoCubicoGramas, 50) / 1000;

    // Faixa regional simulada pelo prefixo numérico do CEP
    const prefixoOrigem = Number.parseInt(origem.slice(0, 2) || '50', 10);
    const prefixoDestino = Number.parseInt(destino.slice(0, 2) || '50', 10);
    const distanciaFaixa = Math.abs(prefixoOrigem - prefixoDestino);

    const mesmoEstadoPe = prefixoOrigem >= 50 && prefixoOrigem <= 56 && prefixoDestino >= 50 && prefixoDestino <= 56;
    const mesmaRegiaoNe = prefixoDestino >= 40 && prefixoDestino <= 65;

    let tarifaBaseBrl = 14.9;
    let prazoEstimadoDias = 3;

    if (mesmoEstadoPe) {
      tarifaBaseBrl = 14.9;
      prazoEstimadoDias = origem.slice(0, 3) === destino.slice(0, 3) ? 2 : 3;
    } else if (mesmaRegiaoNe) {
      tarifaBaseBrl = 22.5;
      prazoEstimadoDias = 5;
    } else {
      tarifaBaseBrl = 29.9 + Math.min(distanciaFaixa, 40) * 0.25;
      prazoEstimadoDias = 8;
    }

    const adicionalPesoBrl = pesoTarifavelKg * 4.5;
    const valorBrl = Number((tarifaBaseBrl + adicionalPesoBrl).toFixed(2));

    return {
      valorBrl,
      prazoEstimadoDias,
    };
  }
}
