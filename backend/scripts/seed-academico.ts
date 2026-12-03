import 'dotenv/config';
import { prisma } from '../src/config/database.js';
import {
  MASSA_ACADEMICA_ORIGEM,
  validarMassaAcademica,
} from '../src/seeds/academicDemo.data.js';
import { passwordHasher } from '../src/utils/password.util.js';

/**
 * Seed acadêmico idempotente e NÃO destrutivo para demonstração do Projeto Origem.
 *
 * - NUNCA apaga dados existentes no banco.
 * - Bloqueado por padrão em `NODE_ENV=production` (exige flag explícita `--confirm-production`).
 * - Uso local/homologação: `npm run seed:academico` (em `backend/`).
 */

async function executarSeedAcademico() {
  const nodeEnv = process.env.NODE_ENV ?? 'development';
  const confirmProd = process.argv.includes('--confirm-production');

  if (nodeEnv === 'production' && !confirmProd) {
    console.error(
      '❌ Seed acadêmico bloqueado em NODE_ENV=production. Para executar conscientemente em homologação, passe --confirm-production.',
    );
    process.exit(1);
  }

  const validacao = validarMassaAcademica(MASSA_ACADEMICA_ORIGEM);
  if (!validacao.valido) {
    console.error('❌ Massa acadêmica inválida:', validacao.erros);
    process.exit(1);
  }

  console.info('🌱 Iniciando seed acadêmico não-destrutivo do Origem...');

  for (const atelieSeed of MASSA_ACADEMICA_ORIGEM.atelies) {
    const senhaHash = await passwordHasher.hash(atelieSeed.senhaDemo);

    const usuario = await prisma.usuario.upsert({
      where: { email: atelieSeed.email },
      update: {},
      create: {
        id: atelieSeed.usuarioId,
        nome: atelieSeed.nome,
        email: atelieSeed.email,
        cpfCnpj: atelieSeed.cpfCnpj,
        telefoneWhatsapp: atelieSeed.whatsapp,
        senhaHash,
        status: 'ATIVO',
      },
    });

    await prisma.usuarioPapel.upsert({
      where: { usuarioId_papel: { usuarioId: usuario.id, papel: 'ARTESAO' } },
      update: {},
      create: { usuarioId: usuario.id, papel: 'ARTESAO' },
    });

    const artesao = await prisma.artesao.upsert({
      where: { usuarioId: usuario.id },
      update: {},
      create: {
        id: atelieSeed.artesaoId,
        usuarioId: usuario.id,
        biografiaCultural: atelieSeed.biografiaCultural,
        tipoChavePix: 'EMAIL',
        chavePixCriptografada: Buffer.from(`sandbox-demo:${atelieSeed.email}`, 'utf8').toString('base64'),
        tecnicaPrincipal: 'Barro/Cerâmica',
      },
    });

    const atelie = await prisma.atelie.upsert({
      where: { id: atelieSeed.atelieId },
      update: {},
      create: {
        id: atelieSeed.atelieId,
        artesaoId: artesao.id,
        nomeComercial: atelieSeed.nomeFantasia,
        poloCultural: atelieSeed.poloCultural,
        status: 'ATIVO',
      },
    });

    await prisma.endereco.upsert({
      where: { atelieId: atelie.id },
      update: {},
      create: {
        atelieId: atelie.id,
        cep: atelieSeed.enderecoOrigem.cep,
        logradouro: atelieSeed.enderecoOrigem.logradouro,
        numero: atelieSeed.enderecoOrigem.numero,
        bairro: atelieSeed.enderecoOrigem.bairro,
        cidade: atelieSeed.enderecoOrigem.cidade,
        uf: atelieSeed.enderecoOrigem.uf,
        isPadrao: false,
      },
    });
  }

  for (const pecaSeed of MASSA_ACADEMICA_ORIGEM.pecas) {
    const existente = await prisma.peca.findUnique({ where: { id: pecaSeed.id } });
    if (!existente) {
      await prisma.peca.create({
        data: {
          id: pecaSeed.id,
          atelieId: pecaSeed.atelieId,
          titulo: pecaSeed.titulo,
          descricao: pecaSeed.descricao,
          tipologia: pecaSeed.tipologia,
          preco: pecaSeed.preco,
          pesoGramas: pecaSeed.pesoGramas,
          comprimentoCm: pecaSeed.comprimentoCm,
          larguraCm: pecaSeed.larguraCm,
          alturaCm: pecaSeed.alturaCm,
          isFragil: pecaSeed.isFragil,
          quantidadeEstoque: pecaSeed.quantidadeEstoque,
          status: 'DISPONIVEL',
          fotos: {
            create: pecaSeed.fotos.map((foto, idx) => ({
              url: foto.url,
              caminhoArmazenamento: `demo/${pecaSeed.id}/${idx + 1}.jpg`,
              ordem: idx,
              isPrincipal: foto.isPrincipal,
            })),
          },
        },
      });
    }
  }

  const comp = MASSA_ACADEMICA_ORIGEM.compradorDemo;
  const compSenhaHash = await passwordHasher.hash(comp.senhaDemo);
  const comprador = await prisma.usuario.upsert({
    where: { email: comp.email },
    update: {},
    create: {
      id: comp.usuarioId,
      nome: comp.nome,
      email: comp.email,
      cpfCnpj: comp.cpfCnpj,
      telefoneWhatsapp: comp.whatsapp,
      senhaHash: compSenhaHash,
      status: 'ATIVO',
    },
  });

  await prisma.usuarioPapel.upsert({
    where: { usuarioId_papel: { usuarioId: comprador.id, papel: 'COMPRADOR' } },
    update: {},
    create: { usuarioId: comprador.id, papel: 'COMPRADOR' },
  });

  const enderecosAtuais = await prisma.endereco.count({
    where: { usuarioId: comprador.id, atelieId: null },
  });
  if (enderecosAtuais === 0) {
    for (const end of comp.enderecos) {
      await prisma.endereco.create({
        data: {
          id: end.id,
          usuarioId: comprador.id,
          cep: end.cep,
          logradouro: end.logradouro,
          numero: end.numero,
          complemento: end.complemento ?? null,
          bairro: end.bairro,
          cidade: end.cidade,
          uf: end.uf,
          isPadrao: end.principal,
        },
      });
    }
  }

  console.info(
    `✅ Seed acadêmico concluído: ${MASSA_ACADEMICA_ORIGEM.atelies.length} ateliês, ${MASSA_ACADEMICA_ORIGEM.pecas.length} peças e 1 comprador demo (${comp.email}) garantidos sem apagar dados existentes.`,
  );
}

executarSeedAcademico()
  .catch((err) => {
    console.error('❌ Falha ao executar seed acadêmico:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
