import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { describe, it } from 'node:test';
import express from 'express';
import { createArtesaoController } from '../../src/controllers/artesao.controller.js';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import type {
  ArtesaoLookupRepository,
  ArtesaoPublico,
  PortfolioArtesaoPublico,
} from '../../src/repositories/artesao.repository.js';
import type { ProdutoPublico } from '../../src/repositories/produto.repository.js';
import { createArtesaoRoutes } from '../../src/routes/artesao.routes.js';
import { ArtesaoService } from '../../src/services/artesao.service.js';

const MESTRE_A_ID = '11111111-1111-4111-8111-111111111111';
const MESTRE_B_ID = '22222222-2222-4222-8222-222222222222';

function criarPeca(
  id: string,
  artisanId: string,
  artisan: string,
  hub: string,
  title: string,
): ProdutoPublico {
  return {
    id,
    title,
    artisan,
    artisanId,
    hub,
    technique: 'Barro / Cerâmica',
    price: 180,
    stock: 2,
    active: true,
    status: 'DISPONIVEL',
    imageUrl: `https://cdn.origem.pe/${id}.webp`,
    imageAlt: title,
    description: `Peça autoral de ${artisan} em ${hub}.`,
  };
}

const pecasMestreA: ProdutoPublico[] = [
  criarPeca('peca-a-1', MESTRE_A_ID, 'Mestre A de Tracunhaém', 'Tracunhaém', 'Caboclo de Lança em Barro 1'),
  criarPeca('peca-a-2', MESTRE_A_ID, 'Mestre A de Tracunhaém', 'Tracunhaém', 'Caboclo de Lança em Barro 2'),
  criarPeca('peca-a-3', MESTRE_A_ID, 'Mestre A de Tracunhaém', 'Tracunhaém', 'Leão de Maracatu 3'),
  criarPeca('peca-a-4', MESTRE_A_ID, 'Mestre A de Tracunhaém', 'Tracunhaém', 'Jarra Figurativa 4'),
];

const pecasMestreB: ProdutoPublico[] = [
  criarPeca('peca-b-1', MESTRE_B_ID, 'Mestre B de Caruaru', 'Caruaru', 'Retirante em Barro 1'),
  criarPeca('peca-b-2', MESTRE_B_ID, 'Mestre B de Caruaru', 'Caruaru', 'Banda de Pífanos 2'),
  criarPeca('peca-b-3', MESTRE_B_ID, 'Mestre B de Caruaru', 'Caruaru', 'Boi Bumbá 3'),
];

const mestreA: ArtesaoPublico = {
  id: MESTRE_A_ID,
  name: 'Mestre A de Tracunhaém',
  hub: 'Tracunhaém',
  technique: 'Barro / Cerâmica',
  bio: 'Quarta geração de ceramistas de Tracunhaém dedicada à modelagem figurativa do maracatu rural.',
  since: 1984,
  photoUrl: 'https://cdn.origem.pe/mestre-a-foto.webp',
  photoAlt: 'Retrato de Mestre A em seu ateliê',
  coverUrl: 'https://cdn.origem.pe/mestre-a-capa.webp',
  coverAlt: 'Forno de barro do Ateliê Mestre A',
  email: 'privado@mestre-a.pe',
  pieces: pecasMestreA,
};

const mestreB: ArtesaoPublico = {
  id: MESTRE_B_ID,
  name: 'Mestre B de Caruaru',
  hub: 'Caruaru',
  technique: 'Barro / Cerâmica',
  bio: 'Tradição figurativa do Alto do Moura em Caruaru.',
  since: 1992,
  photoUrl: 'https://cdn.origem.pe/mestre-b-foto.webp',
  photoAlt: 'Retrato de Mestre B',
  coverUrl: 'https://cdn.origem.pe/mestre-b-capa.webp',
  coverAlt: 'Ateliê de Caruaru',
  email: 'privado@mestre-b.pe',
  pieces: pecasMestreB,
};

function criarRepositorioFake(misturarPecaExterna = false): ArtesaoLookupRepository {
  const mapa = new Map<string, ArtesaoPublico>([
    [mestreA.id, mestreA],
    [mestreB.id, mestreB],
  ]);

  return {
    async findAll() {
      return Array.from(mapa.values());
    },
    async findById(id) {
      return mapa.get(id) ?? null;
    },
    async findPortfolioById(id) {
      const encontrado = mapa.get(id);
      if (!encontrado) return null;
      if (misturarPecaExterna && id === MESTRE_A_ID) {
        return {
          ...encontrado,
          pieces: [...encontrado.pieces, pecasMestreB[0]!],
        };
      }
      return encontrado;
    },
  };
}

async function comServidor<T>(
  service: ArtesaoService,
  executar: (baseUrl: string) => Promise<T>,
): Promise<T> {
  const app = express();
  const controller = createArtesaoController(service);
  app.use('/api/v1/artesaos', createArtesaoRoutes({ artesaoService: service }));
  app.get('/api/artesaos/:id/portfolio', controller.portfolio);
  app.use(errorHandler);

  const server: Server = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });

  try {
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Endereço do servidor de teste inválido.');
    }
    return await executar(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

describe('HU-08 / TC07 — Portfólio do Mestre Artesão e Metadados SEO / Open Graph', () => {
  it('retorna exclusivamente as 4 peças do Mestre A sem nenhuma peça do Mestre B e com SEO/Open Graph populados', async () => {
    const service = new ArtesaoService(criarRepositorioFake(true));

    await comServidor(service, async (baseUrl) => {
      for (const path of [
        `/api/v1/artesaos/${MESTRE_A_ID}/portfolio`,
        `/api/artesaos/${MESTRE_A_ID}/portfolio`,
      ]) {
        const res = await fetch(`${baseUrl}${path}`);
        assert.equal(res.status, 200);

        const body = (await res.json()) as PortfolioArtesaoPublico & Record<string, unknown>;
        assert.equal(body.id, MESTRE_A_ID);
        assert.equal(body.name, mestreA.name);
        assert.equal(body.email, null);
        assert.equal('chavePixCriptografada' in body, false);

        // Isolamento estrito: 4 peças exclusivas do Mestre A, 0 peças do Mestre B
        assert.equal(body.totalPecas, 4);
        assert.equal(body.pieces.length, 4);
        assert.ok(body.pieces.every((p) => p.artisanId === MESTRE_A_ID));
        assert.ok(body.pieces.every((p) => !p.id.startsWith('peca-b-')));

        // Metadados de SEO cultural e Open Graph populados
        assert.ok(body.seo.title.includes(mestreA.name));
        assert.ok(body.seo.title.includes('Tracunhaém'));
        assert.ok(body.seo.description.includes('ceramistas de Tracunhaém'));
        assert.equal(body.seo.canonicalPath, `/artesaos/${MESTRE_A_ID}`);
        assert.ok(body.seo.keywords.includes('Tracunhaém'));

        assert.equal(body.openGraph.type, 'profile');
        assert.equal(body.openGraph.locale, 'pt_BR');
        assert.equal(body.openGraph.siteName, 'Origem');
        assert.ok(body.openGraph.title.includes(mestreA.name));
        assert.ok(body.openGraph.description.length > 20);
        assert.equal(body.openGraph.image, mestreA.coverUrl);
        assert.ok(body.openGraph.url.endsWith(`/artesaos/${MESTRE_A_ID}`));
      }
    });
  });

  it('retorna HTTP 404 para mestre inexistente', async () => {
    const service = new ArtesaoService(criarRepositorioFake());

    await comServidor(service, async (baseUrl) => {
      const res = await fetch(
        `${baseUrl}/api/v1/artesaos/99999999-9999-4999-8999-999999999999/portfolio`,
      );
      assert.equal(res.status, 404);
    });
  });
});
