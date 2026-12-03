import { Prisma } from '../generated/prisma/client.js';
import { prisma } from '../config/database.js';
import type { ProdutoPublico } from './produto.repository.js';

export interface ItemCatalogoFts extends ProdutoPublico {
  readonly polo: string;
  readonly tipologia: string;
  readonly isFragil: boolean;
  readonly rank: number;
}

export interface BuscarCatalogoFtsInput {
  readonly q?: string;
  /** Filtro OR entre os polos informados; vazio = sem filtro de polo. */
  readonly polos: readonly string[];
  /** Filtro OR entre as tipologias informadas; vazio = sem filtro de tipologia. */
  readonly tipologias: readonly string[];
  readonly page: number;
  readonly limit: number;
}

export interface BuscarCatalogoFtsResultado {
  readonly itens: readonly ItemCatalogoFts[];
  readonly totalItens: number;
}

export interface CatalogoFtsRepository {
  buscar(input: BuscarCatalogoFtsInput): Promise<BuscarCatalogoFtsResultado>;
}

interface CatalogoFtsRawRow {
  id: string;
  atelie_id: string;
  titulo: string;
  descricao: string;
  tipologia: string;
  preco: string | number;
  quantidade_estoque: number;
  is_fragil: boolean;
  status: string;
  polo_cultural: string;
  artesao_id: string;
  artesao_nome: string;
  rank: number | string;
  total_count: bigint | number | string;
}

/**
 * Repositório de busca textual Full-Text Search (FTS) do catálogo no PostgreSQL (HU-07 / TC06).
 * Utiliza a coluna gerada `pecas.busca_tsv` indexada por GIN (`pecas_busca_tsv_gin_idx`) e
 * ranqueamento nativo via operador `ts_rank(..., plainto_tsquery('portuguese', ...))`.
 */
export const prismaCatalogoFtsRepository: CatalogoFtsRepository = {
  async buscar(input: BuscarCatalogoFtsInput): Promise<BuscarCatalogoFtsResultado> {
    const termo = input.q?.trim();
    const polos = input.polos.map((v) => v.trim()).filter(Boolean);
    const tipologias = input.tipologias.map((v) => v.trim()).filter(Boolean);
    const emMinusculas = (valores: string[]) =>
      Prisma.join(valores.map((v) => Prisma.sql`LOWER(${v})`));
    const offset = (input.page - 1) * input.limit;

    const condicoes: Prisma.Sql[] = [
      Prisma.sql`p."status" = 'DISPONIVEL'::"StatusPeca"`,
      Prisma.sql`p."quantidade_estoque" > 0`,
      Prisma.sql`a."status" = 'ATIVO'`,
    ];

    // Polo AND tipologia entre si; OR dentro de cada seleção múltipla (valores parametrizados).
    if (polos.length > 0) {
      condicoes.push(Prisma.sql`LOWER(a."polo_cultural") IN (${emMinusculas(polos)})`);
    }

    if (tipologias.length > 0) {
      condicoes.push(Prisma.sql`LOWER(p."tipologia") IN (${emMinusculas(tipologias)})`);
    }

    const rankExpr = termo
      ? Prisma.sql`ts_rank(p."busca_tsv", plainto_tsquery('portuguese', ${termo}))`
      : Prisma.sql`0::real`;

    if (termo) {
      condicoes.push(
        Prisma.sql`p."busca_tsv" @@ plainto_tsquery('portuguese', ${termo})`,
      );
    }

    const whereClause = Prisma.join(condicoes, ' AND ');

    const rows = await prisma.$queryRaw<CatalogoFtsRawRow[]>(Prisma.sql`
      SELECT
        p."id",
        p."atelie_id",
        p."titulo",
        p."descricao",
        p."tipologia",
        p."preco"::text AS "preco",
        p."quantidade_estoque",
        p."is_fragil",
        p."status"::text AS "status",
        a."polo_cultural",
        art."id" AS "artesao_id",
        u."nome" AS "artesao_nome",
        ${rankExpr}::double precision AS "rank",
        COUNT(*) OVER()::bigint AS "total_count"
      FROM "pecas" p
      INNER JOIN "atelies" a ON a."id" = p."atelie_id"
      INNER JOIN "artesaos" art ON art."id" = a."artesao_id"
      INNER JOIN "usuarios" u ON u."id" = art."usuario_id"
      WHERE ${whereClause}
      ORDER BY "rank" DESC, p."criado_em" DESC
      LIMIT ${input.limit}
      OFFSET ${offset}
    `);

    if (rows.length === 0) {
      return { itens: [], totalItens: 0 };
    }

    const pecaIds = rows.map((row) => row.id);
    const fotos = await prisma.fotoPeca.findMany({
      where: { pecaId: { in: pecaIds } },
      select: { pecaId: true, url: true, isPrincipal: true },
      orderBy: { ordem: 'asc' },
    });

    const mapaFotos = new Map<string, Array<{ url: string; isPrincipal: boolean }>>();
    for (const foto of fotos) {
      const lista = mapaFotos.get(foto.pecaId) ?? [];
      lista.push({ url: foto.url, isPrincipal: foto.isPrincipal });
      mapaFotos.set(foto.pecaId, lista);
    }

    const totalItens = Number(rows[0]?.total_count ?? 0);
    const itens: ItemCatalogoFts[] = rows.map((row) => {
      const fotosPeca = mapaFotos.get(row.id) ?? [];
      const principal = fotosPeca.find((f) => f.isPrincipal) ?? fotosPeca[0];
      const galeria = principal
        ? [principal.url, ...fotosPeca.filter((f) => f !== principal).map((f) => f.url)]
        : [];
      const precoNum = Number(row.preco);
      const rankNum = Number(Number(row.rank).toFixed(6));

      return {
        id: row.id,
        atelieId: row.atelie_id,
        status: row.status,
        title: row.titulo,
        artisan: row.artesao_nome.trim(),
        artisanId: row.artesao_id,
        hub: row.polo_cultural,
        polo: row.polo_cultural,
        technique: row.tipologia,
        tipologia: row.tipologia,
        price: Number.isFinite(precoNum) ? precoNum : 0,
        stock: row.quantidade_estoque,
        isFragil: Boolean(row.is_fragil),
        active: true,
        imageUrl: principal?.url ?? '',
        imageAlt: row.titulo,
        description: row.descricao,
        gallery: galeria,
        rank: Number.isFinite(rankNum) ? rankNum : 0,
      };
    });

    return { itens, totalItens };
  },
};
