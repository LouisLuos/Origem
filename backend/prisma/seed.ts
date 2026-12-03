import { fileURLToPath } from 'node:url';
import path from 'node:path';
import type { PapelUsuario, StatusPeca } from '../src/generated/prisma/enums.js';
import { passwordHasher } from '../src/utils/password.util.js';
import { createPixCryptoService } from '../src/utils/pixCrypto.util.js';

export const SEED_SENHA_PADRAO = 'Origem@2026';

// Chave AES-256 usada apenas fora de produção quando PIX_ENCRYPTION_KEY não está definida localmente.
const DEV_FALLBACK_PIX_KEY_HEX =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

export interface SeedFotoSpec {
  readonly url: string;
  readonly caminhoArmazenamento: string;
  readonly isPrincipal: boolean;
  readonly ordem: number;
}

export interface SeedPecaSpec {
  readonly id: string;
  readonly titulo: string;
  readonly descricao: string;
  readonly tipologia: string;
  readonly preco: number;
  readonly pesoGramas: number;
  readonly comprimentoCm: number;
  readonly larguraCm: number;
  readonly alturaCm: number;
  readonly isFragil: boolean;
  readonly quantidadeEstoque: number;
  readonly fotos: readonly SeedFotoSpec[];
}

export interface SeedAtelieSpec {
  readonly usuarioId: string;
  readonly artesaoId: string;
  readonly atelieId: string;
  readonly nomeArtesao: string;
  readonly email: string;
  readonly cpfCnpj: string;
  readonly telefoneWhatsapp: string;
  readonly biografiaCultural: string;
  readonly tecnicaPrincipal: string;
  readonly anoInicio: number;
  readonly fotoUrl: string;
  readonly fotoAlt: string;
  readonly coverUrl: string;
  readonly coverAlt: string;
  readonly nomeComercial: string;
  readonly poloCultural: string;
  readonly enderecoExpedicao: {
    readonly cep: string;
    readonly logradouro: string;
    readonly numero: string;
    readonly complemento?: string;
    readonly bairro: string;
    readonly cidade: string;
    readonly uf: string;
  };
  readonly pecas: readonly SeedPecaSpec[];
}

export interface SeedCompradorSpec {
  readonly usuarioId: string;
  readonly nome: string;
  readonly email: string;
  readonly cpfCnpj: string;
  readonly telefoneWhatsapp: string;
  readonly enderecos: readonly {
    readonly id: string;
    readonly cep: string;
    readonly logradouro: string;
    readonly numero: string;
    readonly complemento?: string;
    readonly bairro: string;
    readonly cidade: string;
    readonly uf: string;
    readonly isPadrao: boolean;
  }[];
}

export const SEED_ATELIES: readonly SeedAtelieSpec[] = [
  {
    usuarioId: '10000000-0000-4000-8000-000000000101',
    artesaoId: '20000000-0000-4000-8000-000000000101',
    atelieId: '30000000-0000-4000-8000-000000000101',
    nomeArtesao: 'Mestre Severino do Barro',
    email: 'artesao.ceramica@origem.demo',
    cpfCnpj: '11122233344',
    telefoneWhatsapp: '81991001001',
    biografiaCultural:
      'Ceramista da terceira geração do Alto do Moura em Caruaru, preservando a modelagem figurativa em barro cozido inspirada em Mestre Vitalino.',
    tecnicaPrincipal: 'Cerâmica Figurativa',
    anoInicio: 1998,
    fotoUrl: 'https://picsum.photos/seed/origem-mestre-severino/600/700',
    fotoAlt: 'Retrato de Mestre Severino do Barro no Alto do Moura',
    coverUrl: 'https://picsum.photos/seed/origem-capa-alto-do-moura/1200/500',
    coverAlt: 'Ateliê de cerâmica figurativa no Alto do Moura',
    nomeComercial: 'Ateliê Barro Vivo do Alto do Moura',
    poloCultural: 'Alto do Moura',
    enderecoExpedicao: {
      cep: '55040120',
      logradouro: 'Rua Mestre Vitalino',
      numero: '42',
      bairro: 'Alto do Moura',
      cidade: 'Caruaru',
      uf: 'PE',
    },
    pecas: [
      {
        id: '40000000-0000-4000-8000-000000000101',
        titulo: 'Trio de Forrozeiros em Barro',
        descricao:
          'Escultura em cerâmica figurativa moldada à mão em barro queimado do Alto do Moura retratando sanfoneiro, zabumbeiro e trianguleiro.',
        tipologia: 'Cerâmica Figurativa',
        preco: 185.0,
        pesoGramas: 920,
        comprimentoCm: 24,
        larguraCm: 14,
        alturaCm: 18,
        isFragil: true,
        quantidadeEstoque: 6,
        fotos: [
          {
            url: 'https://picsum.photos/seed/origem-forrozeiros-barro/800/800',
            caminhoArmazenamento: 'seed/atelie-alto-do-moura/forrozeiros-barro.webp',
            isPrincipal: true,
            ordem: 0,
          },
        ],
      },
      {
        id: '40000000-0000-4000-8000-000000000102',
        titulo: 'Vaso Decorativo de Cerâmica Pintada',
        descricao:
          'Vaso artesanal em barro modelado no torno e pintado com pigmentos terrosos típicos da cerâmica pernambucana.',
        tipologia: 'Cerâmica Figurativa',
        preco: 145.0,
        pesoGramas: 780,
        comprimentoCm: 18,
        larguraCm: 18,
        alturaCm: 26,
        isFragil: true,
        quantidadeEstoque: 8,
        fotos: [
          {
            url: 'https://picsum.photos/seed/origem-vaso-ceramica/800/800',
            caminhoArmazenamento: 'seed/atelie-alto-do-moura/vaso-ceramica.webp',
            isPrincipal: true,
            ordem: 0,
          },
        ],
      },
      {
        id: '40000000-0000-4000-8000-000000000103',
        titulo: 'Gibão Miniatura em Couro Artesanal',
        descricao:
          'Peça decorativa em couro trabalhado à mão no polo do Alto do Moura, homenageando a cultura dos vaqueiros do agreste.',
        tipologia: 'Couro',
        preco: 210.0,
        pesoGramas: 450,
        comprimentoCm: 22,
        larguraCm: 16,
        alturaCm: 8,
        isFragil: false,
        quantidadeEstoque: 5,
        fotos: [
          {
            url: 'https://picsum.photos/seed/origem-gibao-couro/800/800',
            caminhoArmazenamento: 'seed/atelie-alto-do-moura/gibao-couro.webp',
            isPrincipal: true,
            ordem: 0,
          },
        ],
      },
    ],
  },
  {
    usuarioId: '10000000-0000-4000-8000-000000000102',
    artesaoId: '20000000-0000-4000-8000-000000000102',
    atelieId: '30000000-0000-4000-8000-000000000102',
    nomeArtesao: 'Mestra Quitéria da Xilo',
    email: 'artesao.xilo@origem.demo',
    cpfCnpj: '55566677788',
    telefoneWhatsapp: '81992002002',
    biografiaCultural:
      'Gravadora e cordelista de Bezerros, dedica-se ao entalhe em madeira de imburana e à confecção de máscaras populares de Papangu.',
    tecnicaPrincipal: 'Xilogravura',
    anoInicio: 2004,
    fotoUrl: 'https://picsum.photos/seed/origem-mestra-quiteria/600/700',
    fotoAlt: 'Retrato de Mestra Quitéria da Xilo em Bezerros',
    coverUrl: 'https://picsum.photos/seed/origem-capa-bezerros/1200/500',
    coverAlt: 'Ateliê de xilogravura e cordel em Bezerros',
    nomeComercial: 'Ateliê Xilo & Cordel de Bezerros',
    poloCultural: 'Bezerros',
    enderecoExpedicao: {
      cep: '55660000',
      logradouro: 'Avenida Santo Amaro',
      numero: '185',
      bairro: 'Centro',
      cidade: 'Bezerros',
      uf: 'PE',
    },
    pecas: [
      {
        id: '40000000-0000-4000-8000-000000000201',
        titulo: 'Xilogravura Festa no Sertão',
        descricao:
          'Gravura original impressa artesanalmente em papel algodão a partir de matriz de madeira entalhada em Bezerros.',
        tipologia: 'Xilogravura',
        preco: 130.0,
        pesoGramas: 240,
        comprimentoCm: 35,
        larguraCm: 25,
        alturaCm: 3,
        isFragil: false,
        quantidadeEstoque: 10,
        fotos: [
          {
            url: 'https://picsum.photos/seed/origem-xilo-sertao/800/800',
            caminhoArmazenamento: 'seed/atelie-bezerros/xilo-sertao.webp',
            isPrincipal: true,
            ordem: 0,
          },
        ],
      },
      {
        id: '40000000-0000-4000-8000-000000000202',
        titulo: 'Cordel Ilustrado com Capa em Xilogravura',
        descricao:
          'Coletânea de folhetos de cordel pernambucano com capa estampada em xilogravura tradicional de Bezerros.',
        tipologia: 'Xilogravura',
        preco: 85.0,
        pesoGramas: 180,
        comprimentoCm: 22,
        larguraCm: 16,
        alturaCm: 2,
        isFragil: false,
        quantidadeEstoque: 12,
        fotos: [
          {
            url: 'https://picsum.photos/seed/origem-cordel-xilo/800/800',
            caminhoArmazenamento: 'seed/atelie-bezerros/cordel-xilo.webp',
            isPrincipal: true,
            ordem: 0,
          },
        ],
      },
      {
        id: '40000000-0000-4000-8000-000000000203',
        titulo: 'Máscara de Papangu em Papel Machê',
        descricao:
          'Máscara carnavalesca tradicional de Bezerros modelada em papel machê e pintada à mão com cores vibrantes.',
        tipologia: 'Papel Machê',
        preco: 160.0,
        pesoGramas: 320,
        comprimentoCm: 28,
        larguraCm: 20,
        alturaCm: 14,
        isFragil: true,
        quantidadeEstoque: 4,
        fotos: [
          {
            url: 'https://picsum.photos/seed/origem-mascara-papangu/800/800',
            caminhoArmazenamento: 'seed/atelie-bezerros/mascara-papangu.webp',
            isPrincipal: true,
            ordem: 0,
          },
        ],
      },
    ],
  },
];

export const SEED_COMPRADOR: SeedCompradorSpec = {
  usuarioId: '10000000-0000-4000-8000-000000000201',
  nome: 'Maria Clara Compradora',
  email: 'comprador@origem.demo',
  cpfCnpj: '99988877766',
  telefoneWhatsapp: '81993003003',
  enderecos: [
    {
      id: '50000000-0000-4000-8000-000000000201',
      cep: '50030230',
      logradouro: 'Rua do Bom Jesus',
      numero: '120',
      complemento: 'Apto 201',
      bairro: 'Recife Antigo',
      cidade: 'Recife',
      uf: 'PE',
      isPadrao: true,
    },
    {
      id: '50000000-0000-4000-8000-000000000202',
      cep: '53020010',
      logradouro: 'Rua do Amparo',
      numero: '75',
      bairro: 'Amparo',
      cidade: 'Olinda',
      uf: 'PE',
      isPadrao: false,
    },
  ],
};

export interface SeedPersistenceClient {
  upsertUsuario(input: {
    id: string;
    nome: string;
    email: string;
    cpfCnpj: string;
    telefoneWhatsapp: string;
    senhaHash: string;
  }): Promise<{ id: string }>;
  garantirPapel(usuarioId: string, papel: PapelUsuario): Promise<void>;
  upsertArtesao(input: {
    id: string;
    usuarioId: string;
    biografiaCultural: string;
    tipoChavePix: string;
    chavePixCriptografada: string;
    tecnicaPrincipal: string;
    anoInicio: number;
    fotoUrl: string;
    fotoAlt: string;
    coverUrl: string;
    coverAlt: string;
  }): Promise<{ id: string }>;
  upsertAtelie(input: {
    id: string;
    artesaoId: string;
    nomeComercial: string;
    poloCultural: string;
  }): Promise<{ id: string }>;
  upsertEnderecoAtelie(
    atelieId: string,
    endereco: SeedAtelieSpec['enderecoExpedicao'],
  ): Promise<void>;
  upsertPecaComFotos(
    atelieId: string,
    peca: SeedPecaSpec,
  ): Promise<{ id: string; criada: boolean }>;
  upsertEnderecoComprador(
    usuarioId: string,
    endereco: SeedCompradorSpec['enderecos'][number],
  ): Promise<void>;
}

export interface ResultadoSeedAcademico {
  readonly ambiente: string;
  readonly artesaos: number;
  readonly atelies: number;
  readonly pecas: number;
  readonly compradorEmail: string;
  readonly enderecosComprador: number;
  readonly atelieIds: readonly string[];
  readonly pecaIds: readonly string[];
}

export interface ExecutarSeedOptions {
  readonly nodeEnv?: string;
  readonly pixEncryptionKey?: string;
  readonly hashSenha?: (senha: string) => Promise<string>;
  readonly client: SeedPersistenceClient;
}

/**
 * Executa o seed acadêmico mínimo de forma idempotente e não destrutiva.
 * Recusa execução quando `NODE_ENV === 'production'`.
 */
export async function executarSeedAcademico(
  options: ExecutarSeedOptions,
): Promise<ResultadoSeedAcademico> {
  const nodeEnv = (options.nodeEnv ?? process.env.NODE_ENV ?? 'development').trim().toLowerCase();
  if (nodeEnv === 'production') {
    throw new Error(
      'Seed acadêmico bloqueado em produção (NODE_ENV=production). Execute apenas em ambiente local ou de homologação.',
    );
  }

  const hashFn = options.hashSenha ?? ((s: string) => passwordHasher.hash(s));
  const senhaHash = await hashFn(SEED_SENHA_PADRAO);
  const pixCrypto = createPixCryptoService(
    () => options.pixEncryptionKey ?? process.env.PIX_ENCRYPTION_KEY ?? DEV_FALLBACK_PIX_KEY_HEX,
  );

  const atelieIds: string[] = [];
  const pecaIds: string[] = [];

  for (const spec of SEED_ATELIES) {
    const usuario = await options.client.upsertUsuario({
      id: spec.usuarioId,
      nome: spec.nomeArtesao,
      email: spec.email,
      cpfCnpj: spec.cpfCnpj,
      telefoneWhatsapp: spec.telefoneWhatsapp,
      senhaHash,
    });
    await options.client.garantirPapel(usuario.id, 'COMPRADOR');
    await options.client.garantirPapel(usuario.id, 'ARTESAO');

    const chavePixCriptografada = pixCrypto.encrypt(spec.email, usuario.id);
    const artesao = await options.client.upsertArtesao({
      id: spec.artesaoId,
      usuarioId: usuario.id,
      biografiaCultural: spec.biografiaCultural,
      tipoChavePix: 'EMAIL',
      chavePixCriptografada,
      tecnicaPrincipal: spec.tecnicaPrincipal,
      anoInicio: spec.anoInicio,
      fotoUrl: spec.fotoUrl,
      fotoAlt: spec.fotoAlt,
      coverUrl: spec.coverUrl,
      coverAlt: spec.coverAlt,
    });

    const atelie = await options.client.upsertAtelie({
      id: spec.atelieId,
      artesaoId: artesao.id,
      nomeComercial: spec.nomeComercial,
      poloCultural: spec.poloCultural,
    });
    atelieIds.push(atelie.id);

    await options.client.upsertEnderecoAtelie(atelie.id, spec.enderecoExpedicao);

    for (const peca of spec.pecas) {
      const resultadoPeca = await options.client.upsertPecaComFotos(atelie.id, peca);
      pecaIds.push(resultadoPeca.id);
    }
  }

  const comprador = await options.client.upsertUsuario({
    id: SEED_COMPRADOR.usuarioId,
    nome: SEED_COMPRADOR.nome,
    email: SEED_COMPRADOR.email,
    cpfCnpj: SEED_COMPRADOR.cpfCnpj,
    telefoneWhatsapp: SEED_COMPRADOR.telefoneWhatsapp,
    senhaHash,
  });
  await options.client.garantirPapel(comprador.id, 'COMPRADOR');

  for (const endereco of SEED_COMPRADOR.enderecos) {
    await options.client.upsertEnderecoComprador(comprador.id, endereco);
  }

  return {
    ambiente: nodeEnv,
    artesaos: SEED_ATELIES.length,
    atelies: atelieIds.length,
    pecas: pecaIds.length,
    compradorEmail: SEED_COMPRADOR.email,
    enderecosComprador: SEED_COMPRADOR.enderecos.length,
    atelieIds,
    pecaIds,
  };
}

async function createPrismaSeedClient(): Promise<{
  client: SeedPersistenceClient;
  disconnect: () => Promise<void>;
}> {
  const { prisma } = await import('../src/config/database.js');

  const client: SeedPersistenceClient = {
    async upsertUsuario(input) {
      const existente = await prisma.usuario.findUnique({
        where: { email: input.email },
        select: { id: true },
      });
      if (existente) {
        await prisma.usuario.update({
          where: { id: existente.id },
          data: {
            nome: input.nome,
            telefoneWhatsapp: input.telefoneWhatsapp,
            status: 'ATIVO',
          },
        });
        return existente;
      }
      return prisma.usuario.create({
        data: {
          id: input.id,
          nome: input.nome,
          email: input.email,
          cpfCnpj: input.cpfCnpj,
          telefoneWhatsapp: input.telefoneWhatsapp,
          senhaHash: input.senhaHash,
          status: 'ATIVO',
        },
        select: { id: true },
      });
    },

    async garantirPapel(usuarioId, papel) {
      await prisma.usuarioPapel.upsert({
        where: { usuarioId_papel: { usuarioId, papel } },
        update: {},
        create: { usuarioId, papel },
      });
    },

    async upsertArtesao(input) {
      return prisma.artesao.upsert({
        where: { usuarioId: input.usuarioId },
        update: {
          biografiaCultural: input.biografiaCultural,
          tecnicaPrincipal: input.tecnicaPrincipal,
          anoInicio: input.anoInicio,
          fotoUrl: input.fotoUrl,
          fotoAlt: input.fotoAlt,
          coverUrl: input.coverUrl,
          coverAlt: input.coverAlt,
        },
        create: {
          id: input.id,
          usuarioId: input.usuarioId,
          biografiaCultural: input.biografiaCultural,
          tipoChavePix: input.tipoChavePix,
          chavePixCriptografada: input.chavePixCriptografada,
          tecnicaPrincipal: input.tecnicaPrincipal,
          anoInicio: input.anoInicio,
          fotoUrl: input.fotoUrl,
          fotoAlt: input.fotoAlt,
          coverUrl: input.coverUrl,
          coverAlt: input.coverAlt,
        },
        select: { id: true },
      });
    },

    async upsertAtelie(input) {
      return prisma.atelie.upsert({
        where: { artesaoId: input.artesaoId },
        update: {
          nomeComercial: input.nomeComercial,
          poloCultural: input.poloCultural,
          status: 'ATIVO',
        },
        create: {
          id: input.id,
          artesaoId: input.artesaoId,
          nomeComercial: input.nomeComercial,
          poloCultural: input.poloCultural,
          status: 'ATIVO',
        },
        select: { id: true },
      });
    },

    async upsertEnderecoAtelie(atelieId, endereco) {
      await prisma.endereco.upsert({
        where: { atelieId },
        update: {
          cep: endereco.cep,
          logradouro: endereco.logradouro,
          numero: endereco.numero,
          complemento: endereco.complemento ?? null,
          bairro: endereco.bairro,
          cidade: endereco.cidade,
          uf: endereco.uf,
        },
        create: {
          atelieId,
          cep: endereco.cep,
          logradouro: endereco.logradouro,
          numero: endereco.numero,
          complemento: endereco.complemento ?? null,
          bairro: endereco.bairro,
          cidade: endereco.cidade,
          uf: endereco.uf,
        },
      });
    },

    async upsertPecaComFotos(atelieId, peca) {
      const existente = await prisma.peca.findUnique({
        where: { id: peca.id },
        select: { id: true },
      });

      const statusDisponivel: StatusPeca = 'DISPONIVEL';
      if (!existente) {
        await prisma.peca.create({
          data: {
            id: peca.id,
            atelieId,
            titulo: peca.titulo,
            descricao: peca.descricao,
            tipologia: peca.tipologia,
            preco: peca.preco,
            pesoGramas: peca.pesoGramas,
            comprimentoCm: peca.comprimentoCm,
            larguraCm: peca.larguraCm,
            alturaCm: peca.alturaCm,
            isFragil: peca.isFragil,
            quantidadeEstoque: peca.quantidadeEstoque,
            status: statusDisponivel,
          },
        });
      } else {
        await prisma.peca.update({
          where: { id: peca.id },
          data: {
            titulo: peca.titulo,
            descricao: peca.descricao,
            tipologia: peca.tipologia,
            preco: peca.preco,
            isFragil: peca.isFragil,
            status: statusDisponivel,
          },
        });
      }

      for (const foto of peca.fotos) {
        await prisma.fotoPeca.upsert({
          where: { pecaId_ordem: { pecaId: peca.id, ordem: foto.ordem } },
          update: {
            url: foto.url,
            caminhoArmazenamento: foto.caminhoArmazenamento,
            isPrincipal: foto.isPrincipal,
          },
          create: {
            pecaId: peca.id,
            url: foto.url,
            caminhoArmazenamento: foto.caminhoArmazenamento,
            isPrincipal: foto.isPrincipal,
            ordem: foto.ordem,
          },
        });
      }

      return { id: peca.id, criada: !existente };
    },

    async upsertEnderecoComprador(usuarioId, endereco) {
      await prisma.endereco.upsert({
        where: { id: endereco.id },
        update: {
          cep: endereco.cep,
          logradouro: endereco.logradouro,
          numero: endereco.numero,
          complemento: endereco.complemento ?? null,
          bairro: endereco.bairro,
          cidade: endereco.cidade,
          uf: endereco.uf,
          isPadrao: endereco.isPadrao,
        },
        create: {
          id: endereco.id,
          usuarioId,
          cep: endereco.cep,
          logradouro: endereco.logradouro,
          numero: endereco.numero,
          complemento: endereco.complemento ?? null,
          bairro: endereco.bairro,
          cidade: endereco.cidade,
          uf: endereco.uf,
          isPadrao: endereco.isPadrao,
        },
      });
    },
  };

  return {
    client,
    disconnect: () => prisma.$disconnect(),
  };
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  void (async () => {
    const { client, disconnect } = await createPrismaSeedClient();
    try {
      const resultado = await executarSeedAcademico({ client });
      console.info('✅ Seed acadêmico executado com sucesso (idempotente e não destrutivo):', resultado);
    } finally {
      await disconnect();
    }
  })().catch((err) => {
    console.error('❌ Erro ao executar seed acadêmico:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
