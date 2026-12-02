-- HU-16 (T-ARR-01 / TC15): Campos de controle do Direito de Arrependimento em 7 dias (CDC Art. 49)
-- na tabela subpedidos, incluindo código de postagem reversa gratuita nos Correios,
-- congelamento de repasse e controle de estorno integral pós-devolução física.

-- CreateEnum
CREATE TYPE "StatusDevolucaoCdc" AS ENUM (
    'SOLICITADA_AGUARDANDO_POSTAGEM',
    'EM_TRANSITO_REVERSO',
    'CONCLUIDA_ESTORNADA'
);

-- AlterTable
ALTER TABLE "subpedidos"
  ADD COLUMN "devolucao_status" "StatusDevolucaoCdc",
  ADD COLUMN "devolucao_solicitada_em" TIMESTAMP(3),
  ADD COLUMN "codigo_postagem_reversa" VARCHAR(80),
  ADD COLUMN "prazo_postagem_reversa_em" TIMESTAMP(3),
  ADD COLUMN "codigo_rastreio_reverso" VARCHAR(80),
  ADD COLUMN "devolucao_retorno_confirmado_em" TIMESTAMP(3),
  ADD COLUMN "devolucao_repasse_congelado" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "devolucao_repasse_cancelado" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "valor_estorno_devolucao" DECIMAL(10, 2),
  ADD COLUMN "referencia_estorno_devolucao" VARCHAR(120),
  ADD COLUMN "devolucao_observacao_comprador" VARCHAR(500);

-- CreateIndex
CREATE UNIQUE INDEX "subpedidos_codigo_postagem_reversa_key" ON "subpedidos"("codigo_postagem_reversa");
CREATE INDEX "subpedidos_devolucao_status_idx" ON "subpedidos"("devolucao_status");

-- Check constraints de integridade do arrependimento legal (CDC Art. 49)
ALTER TABLE "subpedidos"
  ADD CONSTRAINT "subpedidos_valor_estorno_devolucao_check"
  CHECK ("valor_estorno_devolucao" IS NULL OR "valor_estorno_devolucao" >= 0);

ALTER TABLE "subpedidos"
  ADD CONSTRAINT "subpedidos_devolucao_estorno_consistencia_check"
  CHECK (
    ("devolucao_status" <> 'CONCLUIDA_ESTORNADA')
    OR ("devolucao_retorno_confirmado_em" IS NOT NULL AND "valor_estorno_devolucao" IS NOT NULL AND "devolucao_repasse_cancelado" = true)
  );
