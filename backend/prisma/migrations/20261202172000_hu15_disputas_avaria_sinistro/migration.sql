-- HU-15 (T-DIS-01 / TC14): Tabela disputas vinculada a subpedidos,
-- status de custódia/repasse para congelamento imediato em caso de sinistro (CONGELADO_POR_DISPUTA)
-- e endurecimento RLS sem acesso via Data API do Supabase (anon/authenticated).

-- CreateEnum
CREATE TYPE "StatusRepasseCustodia" AS ENUM (
    'RETIDO_EM_CUSTODIA',
    'CONGELADO_POR_DISPUTA',
    'LIBERADO_POS_SEGURO',
    'LIQUIDADO_PIX',
    'ESTORNADO'
);

-- CreateEnum
CREATE TYPE "StatusDisputa" AS ENUM (
    'ABERTA',
    'EM_ANALISE',
    'RESOLVIDA_SEGURO_FAVORAVEL',
    'RESOLVIDA_REJEITADA'
);

-- AlterTable: adiciona status_repasse em subpedidos sem alterar colunas financeiras imutáveis
ALTER TABLE "subpedidos"
  ADD COLUMN "status_repasse" "StatusRepasseCustodia" NOT NULL DEFAULT 'RETIDO_EM_CUSTODIA';

-- CreateTable
CREATE TABLE "disputas" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "subpedido_id" UUID NOT NULL,
    "comprador_id" UUID NOT NULL,
    "motivo" VARCHAR(120) NOT NULL,
    "descricao" TEXT NOT NULL,
    "fotos_evidencia" JSONB NOT NULL,
    "status" "StatusDisputa" NOT NULL DEFAULT 'ABERTA',
    "prazo_limite_horas" INTEGER NOT NULL DEFAULT 48,
    "aberta_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "laudo_administrativo" TEXT,
    "embalagem_adequada" BOOLEAN,
    "dano_transportadora" BOOLEAN,
    "arbitrada_por_usuario_id" UUID,
    "arbitrada_em" TIMESTAMP(3),
    "valor_reembolso_comprador" DECIMAL(10, 2),
    "status_reembolso_gateway" VARCHAR(40),
    "referencia_estorno_gateway" VARCHAR(120),
    "coberto_por_seguro_carga" BOOLEAN NOT NULL DEFAULT false,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "disputas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "disputas_subpedido_id_key" ON "disputas"("subpedido_id");
CREATE INDEX "disputas_comprador_id_status_idx" ON "disputas"("comprador_id", "status");
CREATE INDEX "disputas_status_aberta_em_idx" ON "disputas"("status", "aberta_em");
CREATE INDEX "subpedidos_status_repasse_idx" ON "subpedidos"("status_repasse");

-- AddForeignKey
ALTER TABLE "disputas"
  ADD CONSTRAINT "disputas_subpedido_id_fkey"
  FOREIGN KEY ("subpedido_id") REFERENCES "subpedidos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "disputas"
  ADD CONSTRAINT "disputas_comprador_id_fkey"
  FOREIGN KEY ("comprador_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "disputas"
  ADD CONSTRAINT "disputas_arbitrada_por_usuario_id_fkey"
  FOREIGN KEY ("arbitrada_por_usuario_id") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Check constraints de integridade de domínio
ALTER TABLE "disputas"
  ADD CONSTRAINT "disputas_prazo_limite_check" CHECK ("prazo_limite_horas" = 48);

ALTER TABLE "disputas"
  ADD CONSTRAINT "disputas_valor_reembolso_check"
  CHECK ("valor_reembolso_comprador" IS NULL OR "valor_reembolso_comprador" >= 0);

ALTER TABLE "disputas"
  ADD CONSTRAINT "disputas_arbitragem_consistencia_check"
  CHECK (
    ("status" IN ('ABERTA', 'EM_ANALISE') AND "arbitrada_em" IS NULL)
    OR ("status" IN ('RESOLVIDA_SEGURO_FAVORAVEL', 'RESOLVIDA_REJEITADA') AND "arbitrada_em" IS NOT NULL AND "laudo_administrativo" IS NOT NULL)
  );

-- Segurança: nova tabela sem acesso pela Data API do Supabase (anon/authenticated)
ALTER TABLE "disputas" ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  papel TEXT;
BEGIN
  FOREACH papel IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = papel) THEN
      EXECUTE format('REVOKE ALL ON TABLE "disputas" FROM %I', papel);
    END IF;
  END LOOP;
END
$$;
