/**
 * Massa de demonstração ACADÊMICA controlada (separada de produção).
 *
 * Fornece:
 * - 2 ateliês distintos em polos culturais e CEPs diferentes (Caruaru + Tracunhaém);
 * - 2 artesãos titulares + 1 comprador demo com 2 endereços salvos (Recife/PE principal + São Paulo/SP);
 * - 6 peças artesanais com preços realistas, estoque disponível, cubagem física, fotos válidas
 *   e técnicas compatíveis com checkout multi-origem (HU-10/HU-12) e recomendação (HU-24).
 */

export interface DemoArtisanAtelieSeed {
  readonly usuarioId: string;
  readonly artesaoId: string;
  readonly atelieId: string;
  readonly nome: string;
  readonly email: string;
  readonly cpfCnpj: string;
  readonly whatsapp: string;
  readonly senhaDemo: string;
  readonly biografiaCultural: string;
  readonly nomeFantasia: string;
  readonly poloCultural: string;
  readonly enderecoOrigem: {
    readonly cep: string;
    readonly logradouro: string;
    readonly numero: string;
    readonly bairro: string;
    readonly cidade: string;
    readonly uf: 'PE';
  };
}

export interface DemoPecaSeed {
  readonly id: string;
  readonly atelieId: string;
  readonly titulo: string;
  readonly descricao: string;
  readonly tipologia: string;
  readonly preco: string;
  readonly pesoGramas: number;
  readonly comprimentoCm: number;
  readonly larguraCm: number;
  readonly alturaCm: number;
  readonly isFragil: boolean;
  readonly quantidadeEstoque: number;
  readonly fotos: readonly { readonly url: string; readonly isPrincipal: boolean }[];
}

export interface DemoCompradorSeed {
  readonly usuarioId: string;
  readonly nome: string;
  readonly email: string;
  readonly cpfCnpj: string;
  readonly whatsapp: string;
  readonly senhaDemo: string;
  readonly enderecos: readonly {
    readonly id: string;
    readonly cep: string;
    readonly logradouro: string;
    readonly numero: string;
    readonly complemento?: string;
    readonly bairro: string;
    readonly cidade: string;
    readonly uf: string;
    readonly principal: boolean;
  }[];
}

export interface MassaAcademicaOrigem {
  readonly atelies: readonly DemoArtisanAtelieSeed[];
  readonly pecas: readonly DemoPecaSeed[];
  readonly compradorDemo: DemoCompradorSeed;
}

export const MASSA_ACADEMICA_ORIGEM: MassaAcademicaOrigem = {
  atelies: [
    {
      usuarioId: '10000000-0000-4000-8000-000000000001',
      artesaoId: '20000000-0000-4000-8000-000000000001',
      atelieId: '30000000-0000-4000-8000-000000000001',
      nome: 'Mestre José Vitalino Neto',
      email: 'mestre.caruaru.demo@origem.local',
      cpfCnpj: '52998224725',
      whatsapp: '81991112222',
      senhaDemo: 'OrigemDemo@2026',
      biografiaCultural:
        'Ceramista da terceira geração do Alto do Moura (Caruaru), dedicado à escultura figurativa em barro cozido retratando o cotidiano do agreste pernambucano.',
      nomeFantasia: 'Ateliê Barro Vivo · Alto do Moura',
      poloCultural: 'Caruaru',
      enderecoOrigem: {
        cep: '55040000',
        logradouro: 'Rua Mestre Vitalino',
        numero: '215',
        bairro: 'Alto do Moura',
        cidade: 'Caruaru',
        uf: 'PE',
      },
    },
    {
      usuarioId: '10000000-0000-4000-8000-000000000002',
      artesaoId: '20000000-0000-4000-8000-000000000002',
      atelieId: '30000000-0000-4000-8000-000000000002',
      nome: 'Mestra Severina de Tracunhaém',
      email: 'mestra.tracunhaem.demo@origem.local',
      cpfCnpj: '11144477735',
      whatsapp: '81993334444',
      senhaDemo: 'OrigemDemo@2026',
      biografiaCultural:
        'Mestra ceramista de Tracunhaém (Zona da Mata Norte), especialista em peças utilitárias, moringas e esculturas sacras queimadas em forno à lenha.',
      nomeFantasia: 'Oficina Cerâmica de Tracunhaém',
      poloCultural: 'Tracunhaém',
      enderecoOrigem: {
        cep: '55805000',
        logradouro: 'Avenida 25 de Agosto',
        numero: '88',
        bairro: 'Centro',
        cidade: 'Tracunhaém',
        uf: 'PE',
      },
    },
  ],
  pecas: [
    {
      id: '40000000-0000-4000-8000-000000000001',
      atelieId: '30000000-0000-4000-8000-000000000001',
      titulo: 'Trio de Forrozeiros em Barro',
      descricao:
        'Escultura figurativa modelada manualmente em barro de Caruaru com acabamento em engobe natural, retratando sanfoneiro, zabumbeiro e triangueiro.',
      tipologia: 'Barro/Cerâmica',
      preco: '185.00',
      pesoGramas: 950,
      comprimentoCm: 24,
      larguraCm: 14,
      alturaCm: 22,
      isFragil: true,
      quantidadeEstoque: 6,
      fotos: [
        { url: 'https://images.unsplash.com/photo-1565193566173-7a0ee3dbe261?w=800', isPrincipal: true },
        { url: 'https://images.unsplash.com/photo-1610701596007-11502861dcfa?w=800', isPrincipal: false },
      ],
    },
    {
      id: '40000000-0000-4000-8000-000000000002',
      atelieId: '30000000-0000-4000-8000-000000000001',
      titulo: 'Casal de Retirantes do Agreste',
      descricao:
        'Peça autoral de cerâmica figurativa do Alto do Moura celebrando a memória sertaneja, queimada em forno artesanal.',
      tipologia: 'Barro/Cerâmica',
      preco: '220.00',
      pesoGramas: 1100,
      comprimentoCm: 22,
      larguraCm: 16,
      alturaCm: 28,
      isFragil: true,
      quantidadeEstoque: 4,
      fotos: [
        { url: 'https://images.unsplash.com/photo-1578749556568-bc2c40e68b61?w=800', isPrincipal: true },
        { url: 'https://images.unsplash.com/photo-1565193566173-7a0ee3dbe261?w=800', isPrincipal: false },
      ],
    },
    {
      id: '40000000-0000-4000-8000-000000000003',
      atelieId: '30000000-0000-4000-8000-000000000001',
      titulo: 'Banda de Pífanos em Miniatura',
      descricao:
        'Conjunto esculpido em barro cru e queimado com pigmentos minerais naturais, tradição icônica de Caruaru.',
      tipologia: 'Barro/Cerâmica',
      preco: '145.00',
      pesoGramas: 700,
      comprimentoCm: 20,
      larguraCm: 12,
      alturaCm: 16,
      isFragil: true,
      quantidadeEstoque: 8,
      fotos: [
        { url: 'https://images.unsplash.com/photo-1610701596007-11502861dcfa?w=800', isPrincipal: true },
        { url: 'https://images.unsplash.com/photo-1578749556568-bc2c40e68b61?w=800', isPrincipal: false },
      ],
    },
    {
      id: '40000000-0000-4000-8000-000000000004',
      atelieId: '30000000-0000-4000-8000-000000000002',
      titulo: 'Moringa de Barro Polido de Tracunhaém',
      descricao:
        'Moringa utilitária em barro de Tracunhaém que mantém a água fresca naturalmente, acompanhada de copo de cerâmica.',
      tipologia: 'Barro/Cerâmica',
      preco: '130.00',
      pesoGramas: 1250,
      comprimentoCm: 18,
      larguraCm: 18,
      alturaCm: 29,
      isFragil: true,
      quantidadeEstoque: 7,
      fotos: [
        { url: 'https://images.unsplash.com/photo-1580910051074-3eb694886505?w=800', isPrincipal: true },
        { url: 'https://images.unsplash.com/photo-1610701596007-11502861dcfa?w=800', isPrincipal: false },
      ],
    },
    {
      id: '40000000-0000-4000-8000-000000000005',
      atelieId: '30000000-0000-4000-8000-000000000002',
      titulo: 'Caboclo de Maracatu Rural em Cerâmica',
      descricao:
        'Escultura de caboclo de lança moldada em barro de Tracunhaém, destacando a força do maracatu da Zona da Mata Norte.',
      tipologia: 'Barro/Cerâmica',
      preco: '260.00',
      pesoGramas: 1400,
      comprimentoCm: 25,
      larguraCm: 18,
      alturaCm: 32,
      isFragil: true,
      quantidadeEstoque: 5,
      fotos: [
        { url: 'https://images.unsplash.com/photo-1565193566173-7a0ee3dbe261?w=800', isPrincipal: true },
        { url: 'https://images.unsplash.com/photo-1580910051074-3eb694886505?w=800', isPrincipal: false },
      ],
    },
    {
      id: '40000000-0000-4000-8000-000000000006',
      atelieId: '30000000-0000-4000-8000-000000000002',
      titulo: 'Vaso Terracota com Textura Entalhada',
      descricao:
        'Vaso decorativo em barro vermelho de Tracunhaém com grafismos entalhados à mão antes da queima.',
      tipologia: 'Barro/Cerâmica',
      preco: '165.00',
      pesoGramas: 1050,
      comprimentoCm: 19,
      larguraCm: 19,
      alturaCm: 26,
      isFragil: true,
      quantidadeEstoque: 6,
      fotos: [
        { url: 'https://images.unsplash.com/photo-1578749556568-bc2c40e68b61?w=800', isPrincipal: true },
        { url: 'https://images.unsplash.com/photo-1580910051074-3eb694886505?w=800', isPrincipal: false },
      ],
    },
  ],
  compradorDemo: {
    usuarioId: '10000000-0000-4000-8000-000000000099',
    nome: 'Maria Clara Compradora Demo',
    email: 'comprador.demo@origem.local',
    cpfCnpj: '39053344705',
    whatsapp: '81995556666',
    senhaDemo: 'OrigemDemo@2026',
    enderecos: [
      {
        id: '50000000-0000-4000-8000-000000000001',
        cep: '50030230',
        logradouro: 'Rua da Aurora',
        numero: '450',
        complemento: 'Apto 302',
        bairro: 'Boa Vista',
        cidade: 'Recife',
        uf: 'PE',
        principal: true,
      },
      {
        id: '50000000-0000-4000-8000-000000000002',
        cep: '01310100',
        logradouro: 'Avenida Paulista',
        numero: '1500',
        complemento: 'Conjunto 82',
        bairro: 'Bela Vista',
        cidade: 'São Paulo',
        uf: 'SP',
        principal: false,
      },
    ],
  },
};

export interface ValidacaoMassaAcademica {
  readonly valido: boolean;
  readonly erros: string[];
}

/** Valida invariantes mínimos da massa acadêmica para checkout multi-origem e recomendação. */
export function validarMassaAcademica(massa: MassaAcademicaOrigem): ValidacaoMassaAcademica {
  const erros: string[] = [];

  if (massa.atelies.length < 2) {
    erros.push('A massa acadêmica exige pelo menos 2 ateliês distintos.');
  }

  const cepsOrigem = new Set(massa.atelies.map((a) => a.enderecoOrigem.cep));
  if (cepsOrigem.size < 2) {
    erros.push('Os ateliês de demonstração devem possuir CEPs de origem distintos.');
  }

  const atelieIds = new Set(massa.atelies.map((a) => a.atelieId));
  const ateliesComPecas = new Set<string>();
  const tecnicasContagem = new Map<string, number>();

  for (const peca of massa.pecas) {
    if (!atelieIds.has(peca.atelieId)) {
      erros.push(`Peça ${peca.id} referencia ateliê inexistente.`);
    }
    ateliesComPecas.add(peca.atelieId);
    const preco = Number(peca.preco);
    if (!Number.isFinite(preco) || preco <= 0 || preco >= 10_000) {
      erros.push(`Peça ${peca.titulo} possui preço fora da faixa acadêmica realista (${peca.preco}).`);
    }
    if (peca.quantidadeEstoque < 1) {
      erros.push(`Peça ${peca.titulo} deve possuir estoque disponível >= 1.`);
    }
    if (peca.fotos.length < 2 || !peca.fotos.some((f) => f.isPrincipal)) {
      erros.push(`Peça ${peca.titulo} deve possuir ao menos 2 fotos com 1 principal.`);
    }
    tecnicasContagem.set(peca.tipologia, (tecnicasContagem.get(peca.tipologia) ?? 0) + 1);
  }

  if (ateliesComPecas.size < 2) {
    erros.push('Ao menos 2 ateliês distintos devem possuir peças cadastradas para checkout multi-origem.');
  }

  if (![...tecnicasContagem.values()].some((count) => count >= 2)) {
    erros.push('Ao menos uma técnica deve ter 2+ peças para suportar recomendações contextuais.');
  }

  const principais = massa.compradorDemo.enderecos.filter((e) => e.principal);
  if (massa.compradorDemo.enderecos.length < 2 || principais.length !== 1) {
    erros.push('Comprador demo deve ter ao menos 2 endereços e exatamente 1 principal.');
  }

  return { valido: erros.length === 0, erros };
}
