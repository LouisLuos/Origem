import { Prisma } from '../generated/prisma/client.js';
import { prisma } from '../config/database.js';
import { AppError } from '../utils/AppError.js';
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
  readonly polo?: string;
  readonly tipologia?: string;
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

/**
 * Detecta erro específico do PostgreSQL indicando ausência da coluna gerada `pecas.busca_tsv`
 * (ex.: migration `20261201223000_hu07_fts_gin_catalogo` ainda não aplicada no banco).
 */
export function isMissingBuscaTsvColumnError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as {
    code?: unknown;
    message?: unknown;
    meta?: { code?: unknown; message?: unknown; driverAdapterError?: { cause?: { code?: unknown; message?: unknown } } };
  };
  const codes = [
    record.code,
    record.meta?.code,
    record.meta?.driverAdapterError?.cause?.code,
  ]
    .filter((c): c is string => typeof c === 'string');
  const messages = [
    record.message,
    record.meta?.message,
    record.meta?.driverAdapterError?.cause?.message,
  ]
    .filter((m): m is string => typeof m === 'string')
    .join(' ')
    .toLowerCase();

  return (
    messages.includes('busca_tsv') &&
    (codes.includes('42703') || codes.includes('P2010') || messages.includes('does not exist') || messages.includes('não existe'))
  );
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

async function executarConsultaFts(
  input: BuscarCatalogoFtsInput,
  usarVetorDinamico: boolean,
): Promise<CatalogoFtsRawRow[]> {
  const termo = input.q?.trim();
  const polo = input.polo?.trim();
  const tipologia = input.tipologia?.trim();
  const offset = (input.page - 1) * input.limit;

  const condicoes: Prisma.Sql[] = [
    Prisma.sql`p."status" = 'DISPONIVEL'::"StatusPeca"`,
    Prisma.sql`p."quantidade_estoque" > 0`,
    Prisma.sql`a."status" = 'ATIVO'`,
  ];

  if (polo) {
    condicoes.push(Prisma.sql`LOWER(a."polo_cultural") = LOWER(${polo})`);
  }

  if (tipologia) {
    condicoes.push(Prisma.sql`LOWER(p."tipologia") = LOWER(${tipologia})`);
  }

  const vetorSql = usarVetorDinamico
    ? Prisma.sql`(
        setweight(to_tsvector('portuguese', coalesce(p."titulo", '')), 'A') ||
        setweight(to_tsvector('portuguese', coalesce(p."descricao", '')), 'B') ||
        setweight(to_tsvector('portuguese', coalesce(p."tipologia", '')), 'C')
      )`
    : Prisma.sql`p."busca_tsv"`;

  const rankExpr = termo
    ? Prisma.sql`ts_rank(${vetorSql}, plainto_tsquery('portuguese', ${termo}))`
    : Prisma.sql`0::real`;

  if (termo) {
    condicoes.push(
      Prisma.sql`${vetorSql} @@ plainto_tsquery('portuguese', ${termo})`,
    );
  }

  const whereClause = Prisma.join(condicoes, ' AND ');

  return prisma.$queryRaw<CatalogoFtsRawRow[]>(Prisma.sql`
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
}

/**
 * Repositório de busca textual Full-Text Search (FTS) do catálogo no PostgreSQL (HU-07 / TC06).
 * Utiliza a coluna gerada `pecas.busca_tsv` indexada por GIN (`pecas_busca_tsv_gin_idx`) e
 * ranqueamento nativo via operador `ts_rank(..., plainto_tsquery('portuguese', ...))`.
 * Caso a coluna `busca_tsv` ainda não exista no banco (erro PostgreSQL 42703), executa o mesmo
 * FTS nativo dinamicamente sobre `titulo`, `descricao` e `tipologia`, sem fabricar resultados falsos.
 */
export const prismaCatalogoFtsRepository: CatalogoFtsRepository = {
  async buscar(input: BuscarCatalogoFtsInput): Promise<BuscarCatalogoFtsResultado> {
    let rows: CatalogoFtsRawRow[];
    let mecanismoBusca: MecanismoBuscaCatalogo = 'postgresql_fts_gin_ts_rank';

    try {
      rows = await executarConsultaFts(input, false);
    } catch (err) {
      if (input.q?.trim() && isMissingBuscaTsvColumnError(err)) {
        console.warn(
          JSON.stringify({
            timestamp: new Date().toISOString(),
            level: 'WARN',
            evento: 'HU07_FTS_COLUNA_BUSCA_TSV_AUSENTE_FALLBACK_DINAMICO',
            mensagem:
              'Coluna pecas.busca_tsv ausente no banco; executando FTS dinâmico em PostgreSQL até aplicação da migration 20261201223000.',
          }),
        );
        mecanismoBusca = 'postgresql_fts_dinamico_fallback';
        try {
          rows = await executarConsultaFts(input, true);
        } catch {
          throw new AppError(
            'Busca textual temporariamente indisponível no banco de dados.',
            503,
            'BUSCA_FTS_INDISPONIVEL',
          );
        }
      } else {
        throw new AppError(
          'Busca textual temporariamente indisponível no banco de dados.',
          503,
          'BUSCA_FTS_INDISPONIVEL',
        );
      }
    }

    if (rows.length === 0) {
      return { itens: [], totalItens: 0, mecanismoBusca };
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

    return { itens, totalItens, mecanismoBusca };
  },
};
