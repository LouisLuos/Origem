-- HU-07 (T-VIT-01 / TC06): Full-Text Search (FTS) com índice GIN e ranqueamento ts_rank em peças,
-- além de índices B-tree para filtros dinâmicos por polo cultural e tipologia.

ALTER TABLE "pecas"
  ADD COLUMN "busca_tsv" tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('portuguese', coalesce("titulo", '')), 'A') ||
    setweight(to_tsvector('portuguese', coalesce("descricao", '')), 'B') ||
    setweight(to_tsvector('portuguese', coalesce("tipologia", '')), 'C')
  ) STORED;

CREATE INDEX "pecas_busca_tsv_gin_idx" ON "pecas" USING GIN ("busca_tsv");
CREATE INDEX "pecas_tipologia_idx" ON "pecas"("tipologia");
CREATE INDEX "atelies_polo_cultural_idx" ON "atelies"("polo_cultural");
