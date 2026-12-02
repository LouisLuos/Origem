-- HU-12 (T-SUB-01 / TC05 / TC11): Tabelas de subpedidos e itens_subpedido,
-- congelamento imutável de valores históricos (trigger SQL), trava de guia de peças frágeis
-- e endurecimento RLS sem acesso via Data API (anon/authenticated).

-- CreateEnum
CREATE TYPE "StatusLogistico" AS ENUM (
    'AGUARDANDO_POSTAGEM',
    'POSTADO',
    'EM_TRANSITO',
    'ENTREGUE',
    'CANCELADO_POR_ATRASO',
    'EM_DISPUTA',
    'DEVOLUCAO_SOLICITADA'
);

-- CreateTable
CREATE TABLE "subpedidos" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "pedido_id" UUID NOT NULL,
    "atelie_id" UUID NOT NULL,
    "valor_pecas_subpedido" DECIMAL(10, 2) NOT NULL,
    "valor_frete_subpedido" DECIMAL(10, 2) NOT NULL,
    "valor_total_subpedido" DECIMAL(10, 2) NOT NULL,
    "contem_peca_fragil" BOOLEAN NOT NULL DEFAULT false,
    "guia_fragil_aceito" BOOLEAN NOT NULL DEFAULT false,
    "guia_fragil_aceito_em" TIMESTAMP(3),
    "guia_fragil_aceito_por_usuario_id" UUID,
    "etiqueta_codigo" VARCHAR(80),
    "etiqueta_valor_seguro" DECIMAL(10, 2),
    "etiqueta_emitida_em" TIMESTAMP(3),
    "status_logistico" "StatusLogistico" NOT NULL DEFAULT 'AGUARDANDO_POSTAGEM',
    "codigo_rastreio" VARCHAR(80),
    "data_limite_postagem" TIMESTAMP(3) NOT NULL,
    "data_postagem" TIMESTAMP(3),
    "data_entrega" TIMESTAMP(3),
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subpedidos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "itens_subpedido" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "subpedido_id" UUID NOT NULL,
    "peca_id" UUID NOT NULL,
    "titulo_historico" VARCHAR NOT NULL,
    "quantidade" INTEGER NOT NULL,
    "is_fragil_historico" BOOLEAN NOT NULL DEFAULT false,
    "preco_unitario_historico" DECIMAL(10, 2) NOT NULL,
    "comissao_plataforma_historica" DECIMAL(10, 2) NOT NULL,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "itens_subpedido_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "subpedidos_pedido_id_atelie_id_key" ON "subpedidos"("pedido_id", "atelie_id");
CREATE INDEX "subpedidos_atelie_id_status_logistico_idx" ON "subpedidos"("atelie_id", "status_logistico");
CREATE INDEX "subpedidos_status_logistico_data_limite_postagem_idx" ON "subpedidos"("status_logistico", "data_limite_postagem");

CREATE UNIQUE INDEX "itens_subpedido_subpedido_id_peca_id_key" ON "itens_subpedido"("subpedido_id", "peca_id");
CREATE INDEX "itens_subpedido_peca_id_idx" ON "itens_subpedido"("peca_id");

-- AddForeignKey
ALTER TABLE "subpedidos"
  ADD CONSTRAINT "subpedidos_pedido_id_fkey"
  FOREIGN KEY ("pedido_id") REFERENCES "pedidos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "subpedidos"
  ADD CONSTRAINT "subpedidos_atelie_id_fkey"
  FOREIGN KEY ("atelie_id") REFERENCES "atelies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "subpedidos"
  ADD CONSTRAINT "subpedidos_guia_fragil_aceito_por_usuario_id_fkey"
  FOREIGN KEY ("guia_fragil_aceito_por_usuario_id") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "itens_subpedido"
  ADD CONSTRAINT "itens_subpedido_subpedido_id_fkey"
  FOREIGN KEY ("subpedido_id") REFERENCES "subpedidos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "itens_subpedido"
  ADD CONSTRAINT "itens_subpedido_peca_id_fkey"
  FOREIGN KEY ("peca_id") REFERENCES "pecas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Check constraints financeiras e de integridade
ALTER TABLE "subpedidos" ADD CONSTRAINT "subpedidos_valor_pecas_check" CHECK ("valor_pecas_subpedido" > 0);
ALTER TABLE "subpedidos" ADD CONSTRAINT "subpedidos_valor_frete_check" CHECK ("valor_frete_subpedido" >= 0);
ALTER TABLE "subpedidos" ADD CONSTRAINT "subpedidos_valor_total_check"
  CHECK ("valor_total_subpedido" = "valor_pecas_subpedido" + "valor_frete_subpedido");
ALTER TABLE "subpedidos" ADD CONSTRAINT "subpedidos_guia_fragil_aceito_check"
  CHECK (
    ("guia_fragil_aceito" = false AND "guia_fragil_aceito_em" IS NULL)
    OR ("guia_fragil_aceito" = true AND "guia_fragil_aceito_em" IS NOT NULL)
  );
ALTER TABLE "subpedidos" ADD CONSTRAINT "subpedidos_etiqueta_fragil_trava_check"
  CHECK (
    "etiqueta_emitida_em" IS NULL
    OR "contem_peca_fragil" = false
    OR "guia_fragil_aceito" = true
  );

ALTER TABLE "itens_subpedido" ADD CONSTRAINT "itens_subpedido_quantidade_check" CHECK ("quantidade" > 0);
ALTER TABLE "itens_subpedido" ADD CONSTRAINT "itens_subpedido_preco_historico_check" CHECK ("preco_unitario_historico" >= 0);
ALTER TABLE "itens_subpedido" ADD CONSTRAINT "itens_subpedido_comissao_historica_check" CHECK ("comissao_plataforma_historica" >= 0);

-- Triggers de imutabilidade financeira histórica (TC05 / HU-12 Cenário 2)
CREATE FUNCTION "impedir_mutacao_historica_subpedido"() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog
AS $$
BEGIN
  IF NEW."pedido_id" IS DISTINCT FROM OLD."pedido_id"
     OR NEW."atelie_id" IS DISTINCT FROM OLD."atelie_id"
     OR NEW."valor_pecas_subpedido" IS DISTINCT FROM OLD."valor_pecas_subpedido"
     OR NEW."valor_frete_subpedido" IS DISTINCT FROM OLD."valor_frete_subpedido"
     OR NEW."valor_total_subpedido" IS DISTINCT FROM OLD."valor_total_subpedido" THEN
    RAISE EXCEPTION 'Valores históricos de subpedidos são imutáveis após a geração.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "subpedidos_protege_valores_historicos"
  BEFORE UPDATE ON "subpedidos"
  FOR EACH ROW EXECUTE FUNCTION "impedir_mutacao_historica_subpedido"();

CREATE FUNCTION "impedir_mutacao_historica_item_subpedido"() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION 'itens_subpedido possui valores históricos imutáveis: UPDATE não é permitido.'
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER "itens_subpedido_bloqueia_update"
  BEFORE UPDATE ON "itens_subpedido"
  FOR EACH ROW EXECUTE FUNCTION "impedir_mutacao_historica_item_subpedido"();

-- Segurança: novas tabelas sem acesso pela Data API do Supabase (anon/authenticated)
ALTER TABLE "subpedidos" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "itens_subpedido" ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  papel TEXT;
BEGIN
  FOREACH papel IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = papel) THEN
      EXECUTE format('REVOKE ALL ON "subpedidos", "itens_subpedido" FROM %I', papel);
      EXECUTE format('REVOKE ALL ON FUNCTION "impedir_mutacao_historica_subpedido"() FROM %I', papel);
      EXECUTE format('REVOKE ALL ON FUNCTION "impedir_mutacao_historica_item_subpedido"() FROM %I', papel);
    END IF;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION "impedir_mutacao_historica_subpedido"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "impedir_mutacao_historica_item_subpedido"() FROM PUBLIC;
