-- HU-11: suporte a endereço principal/padrão no Livro de Endereços do comprador.
-- Garante no máximo um endereço padrão por comprador (endereços de ateliê não usam is_padrao).
ALTER TABLE "enderecos"
  ADD COLUMN IF NOT EXISTS "is_padrao" BOOLEAN NOT NULL DEFAULT false;

-- Promove o endereço mais antigo de cada comprador que ainda não possui endereço principal.
WITH primeiros AS (
  SELECT DISTINCT ON ("usuario_id") "id"
  FROM "enderecos"
  WHERE "usuario_id" IS NOT NULL
    AND "atelie_id" IS NULL
    AND "usuario_id" NOT IN (
      SELECT "usuario_id"
      FROM "enderecos"
      WHERE "usuario_id" IS NOT NULL
        AND "atelie_id" IS NULL
        AND "is_padrao" = true
    )
  ORDER BY "usuario_id", "criado_em" ASC, "id" ASC
)
UPDATE "enderecos"
SET "is_padrao" = true
WHERE "id" IN (SELECT "id" FROM primeiros);

CREATE UNIQUE INDEX IF NOT EXISTS "enderecos_usuario_padrao_unico_idx"
  ON "enderecos" ("usuario_id")
  WHERE "usuario_id" IS NOT NULL AND "atelie_id" IS NULL AND "is_padrao" = true;
