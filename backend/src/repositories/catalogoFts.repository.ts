import { Prisma } from '../generated/prisma/client.js';
import { prisma } from '../config/database.js';
import type { ProdutoPublico } from './produto.repository.js';

export type MecanismoBuscaCatalogo =
  | 'postgresql_fts_gin_ts_rank'
  | 'postgresql_fts_dinamico_fallback';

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
  readonly mecanismoBusca?: MecanismoBuscaCatalogo;
}

export interface CatalogoFtsRepository {
  buscar(input: BuscarCatalogoFtsInput): Promise<BuscarCatalogoFtsResultado>;
}

export interface CatalogoFtsRawRow {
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

export interface CatalogoFtsFotoRow {
  readonly pecaId: string;
  readonly url: string;
  readonly isPrincipal: boolean;
}

export interface PrismaCatalogoFtsDeps {
  readonly queryRaw?: (query: Prisma.Sql) => Promise<CatalogoFtsRawRow[]>;
  readonly findFotos?: (pecaIds: string[]) => Promise<CatalogoFtsFotoRow[]>;
}

const PG_ACENTOS_ORIGEM = 'áàâãäéèêëíìîïóòôõöúùûüçñ';
const PG_ACENTOS_DESTINO = 'aaaaaeeeeiiiiooooouuuucn';

export function removerAcentos(valor: string): string {
  return valor
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function sqlFoldAcentos(expr: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`translate(LOWER(${expr}), ${PG_ACENTOS_ORIGEM}, ${PG_ACENTOS_DESTINO})`;
}

/**
 * Identifica erro de coluna `busca_tsv` ausente no PostgreSQL (SQLSTATE 42703 / P2010),
 * permitindo acionar o fallback FTS dinâmico sem retornar HTTP 500.
 */
export function isMissingFtsColumnError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;

  const record = err as {
    code?: unknown;
    message?: unknown;
    meta?: { code?: unknown; message?: unknown };
  };
  const pgCode =
    typeof record.meta?.code === 'string'
      ? record.meta.code
      : typeof record.code === 'string'
        ? record.code
        : '';
  const msg = `${typeof record.message === 'string' ? record.message : ''} ${typeof record.meta?.message === 'string' ? record.meta.message : ''}`;

  if (pgCode === '42703') {
    return true;
  }

  return /busca_tsv/i.test(msg) && /(does not exist|não existe|column)/i.test(msg);
}

function buildCatalogoQuery(input: BuscarCatalogoFtsInput, usarColunaTsv: boolean): Prisma.Sql {
  const termo = input.q?.trim();
  const termoSemAcento = termo ? removerAcentos(termo).toLowerCase() : undefined;
  const polos = input.polos.map((v) => removerAcentos(v).toLowerCase()).filter(Boolean);
  const tipologias = input.tipologias.map((v) => removerAcentos(v).toLowerCase()).filter(Boolean);
  const offset = (input.page - 1) * input.limit;

  const condicoes: Prisma.Sql[] = [
    Prisma.sql`p."status" = 'DISPONIVEL'::"StatusPeca"`,
    Prisma.sql`p."quantidade_estoque" > 0`,
    Prisma.sql`a."status" = 'ATIVO'`,
  ];

  // Polo AND tipologia entre si; OR dentro de cada seleção múltipla (insensível a acento/caixa).
  if (polos.length > 0) {
    const polosSql = Prisma.join(polos.map((v) => Prisma.sql`${v}`));
    condicoes.push(Prisma.sql`${sqlFoldAcentos(Prisma.sql`a."polo_cultural"`)} IN (${polosSql})`);
  }

  if (tipologias.length > 0) {
    const tipologiasSql = Prisma.join(tipologias.map((v) => Prisma.sql`${v}`));
    condicoes.push(Prisma.sql`${sqlFoldAcentos(Prisma.sql`p."tipologia"`)} IN (${tipologiasSql})`);
  }

  // Vetor FTS dinâmico sem acentos (dispensa extensão unaccent, 100% nativo no PostgreSQL).
  const dynamicFoldedTsv = Prisma.sql`(
    setweight(to_tsvector('portuguese', ${sqlFoldAcentos(Prisma.sql`coalesce(p."titulo", '')`)}), 'A') ||
    setweight(to_tsvector('portuguese', ${sqlFoldAcentos(Prisma.sql`coalesce(p."descricao", '')`)}), 'B') ||
    setweight(to_tsvector('portuguese', ${sqlFoldAcentos(Prisma.sql`coalesce(p."tipologia", '')`)}), 'C') ||
    setweight(to_tsvector('portuguese', ${sqlFoldAcentos(Prisma.sql`coalesce(a."polo_cultural", '')`)}), 'D')
  )`;

  let rankExpr: Prisma.Sql = Prisma.sql`0::real`;

  if (termo && termoSemAcento) {
    if (usarColunaTsv) {
      rankExpr = Prisma.sql`GREATEST(
        ts_rank(p."busca_tsv", plainto_tsquery('portuguese', ${termo})),
        ts_rank(${dynamicFoldedTsv}, plainto_tsquery('portuguese', ${termoSemAcento}))
      )`;
      condicoes.push(
        Prisma.sql`(
          p."busca_tsv" @@ plainto_tsquery('portuguese', ${termo})
          OR ${dynamicFoldedTsv} @@ plainto_tsquery('portuguese', ${termoSemAcento})
        )`,
      );
    } else {
      rankExpr = Prisma.sql`ts_rank(${dynamicFoldedTsv}, plainto_tsquery('portuguese', ${termoSemAcento}))`;
      condicoes.push(
        Prisma.sql`${dynamicFoldedTsv} @@ plainto_tsquery('portuguese', ${termoSemAcento})`,
      );
    }
  }

  const whereClause = Prisma.join(condicoes, ' AND ');

  return Prisma.sql`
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
  `;
}

/**
 * Repositório de busca textual Full-Text Search (FTS) do catálogo no PostgreSQL (HU-07 / TC06).
 * - Utiliza `pecas.busca_tsv` (índice GIN) combinado com dobra de acentos nativa para aceitar
 *   buscas com e sem acento (ex.: `ceramica` e `cerâmica`).
 * - Caso a coluna `busca_tsv` não exista no banco alvo, aciona fallback FTS dinâmico seguro
 *   em vez de retornar HTTP 500.
 */
export function createPrismaCatalogoFtsRepository(
  deps: PrismaCatalogoFtsDeps = {},
): CatalogoFtsRepository {
  const queryRaw =
    deps.queryRaw ?? ((query: Prisma.Sql) => prisma.$queryRaw<CatalogoFtsRawRow[]>(query));
  const findFotos =
    deps.findFotos ??
    ((pecaIds: string[]) =>
      prisma.fotoPeca.findMany({
        where: { pecaId: { in: pecaIds } },
        select: { pecaId: true, url: true, isPrincipal: true },
        orderBy: { ordem: 'asc' },
      }));

  return {
    async buscar(input: BuscarCatalogoFtsInput): Promise<BuscarCatalogoFtsResultado> {
      let rows: CatalogoFtsRawRow[];
      let mecanismoBusca: MecanismoBuscaCatalogo = 'postgresql_fts_gin_ts_rank';

      try {
        rows = await queryRaw(buildCatalogoQuery(input, true));
      } catch (err) {
        if (!isMissingFtsColumnError(err)) {
          throw err;
        }
        mecanismoBusca = 'postgresql_fts_dinamico_fallback';
        rows = await queryRaw(buildCatalogoQuery(input, false));
      }

      if (rows.length === 0) {
        return { itens: [], totalItens: 0, mecanismoBusca };
      }

      const pecaIds = rows.map((row) => row.id);
      const fotos = await findFotos(pecaIds);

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

      return { itens, totalItens, mecanismoBusca };
    },
  };
}

export const prismaCatalogoFtsRepository: CatalogoFtsRepository = createPrismaCatalogoFtsRepository();
