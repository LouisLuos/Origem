-- HU-14 (T-CUS-01 / TC13): Tabela repasses_pix com cálculo de comissão da plataforma,
-- snapshot imutável da Chave Pix (trigger SQL), janela D+7 pós-entrega,
-- liquidação via Pix com Idempotency-Key e código End-to-End do BACEN, e endurecimento RLS.

-- CreateEnum
CREATE TYPE "StatusRepassePix" AS ENUM (
    'RETIDO_EM_CUSTODIA',
    'CONGELADO_POR_DISPUTA',
    'LIQUIDADO_PIX',
    'CANCELADO'
);

-- CreateTable
CREATE TABLE "repasses_pix" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "subpedido_id" UUID NOT NULL,
    "atelie_id" UUID NOT NULL,
    "artesao_id" UUID NOT NULL,
    "valor_bruto_pecas" DECIMAL(10, 2) NOT NULL,
    "taxa_comissao_percentual" DECIMAL(5, 2) NOT NULL,
    "valor_comissao_plataforma" DECIMAL(10, 2) NOT NULL,
    "valor_liquido_artesao" DECIMAL(10, 2) NOT NULL,
    "tipo_chave_pix_snapshot" VARCHAR(40) NOT NULL,
    "chave_pix_criptografada_snapshot" VARCHAR NOT NULL,
    "status" "StatusRepassePix" NOT NULL DEFAULT 'RETIDO_EM_CUSTODIA',
    "data_entrega_confirmada" TIMESTAMP(3),
    "data_previsao_liberacao" TIMESTAMP(3),
    "idempotency_key" VARCHAR(128) NOT NULL,
    "codigo_end_to_end_bacen" VARCHAR(64),
    "liquidado_em" TIMESTAMP(3),
    "motivo_congelamento" VARCHAR(255),
    "congelado_em" TIMESTAMP(3),
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "repasses_pix_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "repasses_pix_subpedido_id_key" ON "repasses_pix"("subpedido_id");
CREATE UNIQUE INDEX "repasses_pix_idempotency_key_key" ON "repasses_pix"("idempotency_key");
CREATE UNIQUE INDEX "repasses_pix_codigo_end_to_end_bacen_key" ON "repasses_pix"("codigo_end_to_end_bacen");
CREATE INDEX "repasses_pix_atelie_id_status_idx" ON "repasses_pix"("atelie_id", "status");
CREATE INDEX "repasses_pix_status_data_previsao_liberacao_idx" ON "repasses_pix"("status", "data_previsao_liberacao");

-- AddForeignKey
ALTER TABLE "repasses_pix"
  ADD CONSTRAINT "repasses_pix_subpedido_id_fkey"
  FOREIGN KEY ("subpedido_id") REFERENCES "subpedidos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "repasses_pix"
  ADD CONSTRAINT "repasses_pix_atelie_id_fkey"
  FOREIGN KEY ("atelie_id") REFERENCES "atelies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "repasses_pix"
  ADD CONSTRAINT "repasses_pix_artesao_id_fkey"
  FOREIGN KEY ("artesao_id") REFERENCES "artesaos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Check constraints financeiras e de estado (HU-14)
ALTER TABLE "repasses_pix" ADD CONSTRAINT "repasses_pix_valor_bruto_check" CHECK ("valor_bruto_pecas" > 0);
ALTER TABLE "repasses_pix" ADD CONSTRAINT "repasses_pix_taxa_comissao_check" CHECK ("taxa_comissao_percentual" >= 0 AND "taxa_comissao_percentual" <= 50);
ALTER TABLE "repasses_pix" ADD CONSTRAINT "repasses_pix_valor_comissao_check" CHECK ("valor_comissao_plataforma" >= 0);
ALTER TABLE "repasses_pix" ADD CONSTRAINT "repasses_pix_valor_liquido_check"
  CHECK ("valor_liquido_artesao" >= 0 AND "valor_liquido_artesao" = "valor_bruto_pecas" - "valor_comissao_plataforma");
ALTER TABLE "repasses_pix" ADD CONSTRAINT "repasses_pix_liquidado_bacen_check"
  CHECK (
    ("status" <> 'LIQUIDADO_PIX')
    OR ("codigo_end_to_end_bacen" IS NOT NULL AND "liquidado_em" IS NOT NULL)
  );

-- Trigger de imutabilidade do snapshot da Chave Pix e valores financeiros (Cenário 1 BDD)
CREATE FUNCTION "impedir_mutacao_snapshot_repasse_pix"() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog
AS $$
BEGIN
  IF NEW."subpedido_id" IS DISTINCT FROM OLD."subpedido_id"
     OR NEW."valor_bruto_pecas" IS DISTINCT FROM OLD."valor_bruto_pecas"
     OR NEW."taxa_comissao_percentual" IS DISTINCT FROM OLD."taxa_comissao_percentual"
     OR NEW."valor_comissao_plataforma" IS DISTINCT FROM OLD."valor_comissao_plataforma"
     OR NEW."valor_liquido_artesao" IS DISTINCT FROM OLD."valor_liquido_artesao"
     OR NEW."tipo_chave_pix_snapshot" IS DISTINCT FROM OLD."tipo_chave_pix_snapshot"
     OR NEW."chave_pix_criptografada_snapshot" IS DISTINCT FROM OLD."chave_pix_criptografada_snapshot"
     OR NEW."idempotency_key" IS DISTINCT FROM OLD."idempotency_key" THEN
    RAISE EXCEPTION 'Snapshot da Chave Pix e valores financeiros de repasses_pix são imutáveis.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "repasses_pix_protege_snapshot"
  BEFORE UPDATE ON "repasses_pix"
  FOR EACH ROW EXECUTE FUNCTION "impedir_mutacao_snapshot_repasse_pix"();

-- Segurança: nova tabela sem acesso pela Data API do Supabase (anon/authenticated)
ALTER TABLE "repasses_pix" ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  papel TEXT;
BEGIN
  FOREACH papel IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = papel) THEN
      EXECUTE format('REVOKE ALL ON TABLE "repasses_pix" FROM %I', papel);
    END IF;
  END LOOP;
END
$$;
