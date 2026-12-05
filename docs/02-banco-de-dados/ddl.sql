-- =============================================================================
-- Projeto Origem — Marketplace de artesanato e economia criativa de Pernambuco
-- AV2 · Modelo Físico (DDL) · PostgreSQL 13+
-- -----------------------------------------------------------------------------
-- Fonte: banco real da aplicação (backend/prisma/schema.prisma + migrations).
-- Ajustes feitos SOMENTE neste script da AV2 (as migrations do app não mudam):
--   * constraints nomeadas por convenção: pk_, fk_, uq_, ck_;
--   * VARCHAR(n) com tamanho explícito e TIMESTAMPTZ no lugar de TIMESTAMP;
--   * PK composta nas tabelas associativas / entidades fracas
--     (usuarios_papeis, atelies_curadores, fotos_peca, itens_subpedido);
--   * tipos ENUM em snake_case;
--   * CHECKs de coerência de datas e de formato marcados com "[AV2]".
-- Ficam de fora: RLS, GRANT/REVOKE (específicos do Supabase).
-- Execução: psql -d origem -v ON_ERROR_STOP=1 -f ddl.sql
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 0. Limpeza (permite rodar o script do zero quantas vezes for preciso)
-- -----------------------------------------------------------------------------
DROP TABLE IF EXISTS
  disputas, repasses_pix, itens_subpedido, subpedidos,
  outbox_eventos_notificacao, webhooks_pagamento, pagamentos, pedidos,
  logs_notificacoes, reservas, reservas_grupos, auditoria_seguranca,
  recuperacoes_senha, auth_login_attempts, fotos_peca, pecas, enderecos,
  atelies_curadores, atelies, artesaos, usuarios_papeis, usuarios
  CASCADE;

DROP FUNCTION IF EXISTS fn_auditoria_somente_insercao() CASCADE;
DROP FUNCTION IF EXISTS fn_protege_valores_subpedido() CASCADE;
DROP FUNCTION IF EXISTS fn_bloqueia_update_item_subpedido() CASCADE;
DROP FUNCTION IF EXISTS fn_protege_snapshot_repasse_pix() CASCADE;

DROP TYPE IF EXISTS
  papel_usuario, status_peca, status_reserva, canal_notificacao,
  status_notificacao, status_pedido, metodo_pagamento, status_pagamento,
  status_processamento_webhook, status_evento_outbox, status_logistico,
  status_devolucao_cdc, status_repasse_custodia, status_repasse_pix,
  status_disputa
  CASCADE;

-- -----------------------------------------------------------------------------
-- 1. Domínios enumerados (listas fechadas de status)
-- -----------------------------------------------------------------------------
CREATE TYPE papel_usuario      AS ENUM ('COMPRADOR', 'ARTESAO', 'CURADOR', 'ADMIN');
CREATE TYPE status_peca        AS ENUM ('DISPONIVEL', 'RESERVADA', 'VENDIDA', 'ARQUIVADA');
CREATE TYPE status_reserva     AS ENUM ('ATIVA', 'CONFIRMADA', 'CANCELADA', 'EXPIRADA');
CREATE TYPE canal_notificacao  AS ENUM ('EMAIL', 'WHATSAPP');
CREATE TYPE status_notificacao AS ENUM ('ENFILEIRADA', 'PROCESSANDO', 'ENVIADA',
                                        'FALHA_TRANSITORIA', 'FALHA_PERMANENTE', 'IGNORADA');
CREATE TYPE status_pedido      AS ENUM ('PENDENTE_PAGAMENTO', 'APROVADO', 'RECUSADO',
                                        'EXPIRADO', 'CANCELADO', 'RECONCILIACAO_ESTORNO');
CREATE TYPE metodo_pagamento   AS ENUM ('PIX', 'CARTAO_CREDITO');
CREATE TYPE status_pagamento   AS ENUM ('CRIADO', 'PENDENTE', 'APROVADO', 'RECUSADO', 'EXPIRADO',
                                        'CANCELADO', 'ESTORNADO', 'ERRO_COMUNICACAO');
CREATE TYPE status_processamento_webhook AS ENUM ('RECEBIDO', 'PROCESSADO', 'IGNORADO_DUPLICADO', 'ERRO');
CREATE TYPE status_evento_outbox AS ENUM ('PENDENTE', 'PUBLICADO', 'FALHA');
CREATE TYPE status_logistico   AS ENUM ('AGUARDANDO_POSTAGEM', 'POSTADO', 'EM_TRANSITO', 'ENTREGUE',
                                        'CANCELADO_POR_ATRASO', 'EM_DISPUTA', 'DEVOLUCAO_SOLICITADA');
CREATE TYPE status_devolucao_cdc AS ENUM ('SOLICITADA_AGUARDANDO_POSTAGEM', 'EM_TRANSITO_REVERSO',
                                          'CONCLUIDA_ESTORNADA');
CREATE TYPE status_repasse_custodia AS ENUM ('RETIDO_EM_CUSTODIA', 'CONGELADO_POR_DISPUTA',
                                             'LIBERADO_POS_SEGURO', 'LIQUIDADO_PIX', 'ESTORNADO');
CREATE TYPE status_repasse_pix AS ENUM ('RETIDO_EM_CUSTODIA', 'CONGELADO_POR_DISPUTA',
                                        'CONGELADO_POR_ARREPENDIMENTO', 'LIQUIDADO_PIX', 'CANCELADO');
CREATE TYPE status_disputa     AS ENUM ('ABERTA', 'EM_ANALISE', 'RESOLVIDA_SEGURO_FAVORAVEL',
                                        'RESOLVIDA_REJEITADA');

-- =============================================================================
-- 2. Identidade e acesso
-- =============================================================================

-- Superclasse da generalização: todo ator (comprador, artesão, curador, admin) é um usuário.
CREATE TABLE usuarios (
  id                     UUID          NOT NULL DEFAULT gen_random_uuid(),
  nome                   VARCHAR(160)  NOT NULL,
  email                  VARCHAR(254)  NOT NULL,
  cpf_cnpj               VARCHAR(14)   NOT NULL,
  telefone_whatsapp      VARCHAR(11)   NOT NULL,
  senha_hash             VARCHAR(255)  NOT NULL,
  status                 VARCHAR(10)   NOT NULL DEFAULT 'ATIVO',
  criado_em              TIMESTAMPTZ   NOT NULL DEFAULT now(),
  sessoes_validas_desde  TIMESTAMPTZ,
  CONSTRAINT pk_usuarios          PRIMARY KEY (id),
  CONSTRAINT uq_usuarios_email    UNIQUE (email),
  CONSTRAINT uq_usuarios_cpf_cnpj UNIQUE (cpf_cnpj),
  CONSTRAINT ck_usuarios_status   CHECK (status IN ('ATIVO', 'INATIVO', 'SUSPENSO')),
  -- [AV2] espelham as validações da API: e-mail normalizado, CPF (11) ou CNPJ (14), telefone com DDD
  CONSTRAINT ck_usuarios_email    CHECK (email = lower(email) AND email LIKE '%_@_%._%'),
  CONSTRAINT ck_usuarios_cpf_cnpj CHECK (cpf_cnpj ~ '^([0-9]{11}|[0-9A-Z]{12}[0-9]{2})$'),
  CONSTRAINT ck_usuarios_telefone CHECK (telefone_whatsapp ~ '^[0-9]{10,11}$'),
  CONSTRAINT ck_usuarios_nome     CHECK (char_length(btrim(nome)) >= 3)
);

-- Papéis múltiplos por usuário (atributo multivalorado): PK composta impede papel repetido.
CREATE TABLE usuarios_papeis (
  usuario_id  UUID           NOT NULL,
  papel       papel_usuario  NOT NULL,
  CONSTRAINT pk_usuarios_papeis PRIMARY KEY (usuario_id, papel),
  CONSTRAINT fk_usuarios_papeis_usuario FOREIGN KEY (usuario_id)
    REFERENCES usuarios (id) ON DELETE CASCADE ON UPDATE CASCADE  -- papel não existe sem o usuário
);

-- Controle de força bruta no login (sem FK: registra também e-mails inexistentes).
CREATE TABLE auth_login_attempts (
  id               UUID          NOT NULL DEFAULT gen_random_uuid(),
  email            VARCHAR(254)  NOT NULL,
  failed_attempts  INTEGER       NOT NULL DEFAULT 0,
  locked_until     TIMESTAMPTZ,
  updated_at       TIMESTAMPTZ   NOT NULL DEFAULT now(),
  CONSTRAINT pk_auth_login_attempts       PRIMARY KEY (id),
  CONSTRAINT uq_auth_login_attempts_email UNIQUE (email),
  CONSTRAINT ck_auth_login_attempts_falhas CHECK (failed_attempts >= 0)  -- [AV2]
);

-- Token de recuperação de senha (HU-02): só o hash SHA-256 é guardado.
CREATE TABLE recuperacoes_senha (
  id          UUID         NOT NULL DEFAULT gen_random_uuid(),
  usuario_id  UUID         NOT NULL,
  token_hash  CHAR(64)     NOT NULL,
  expira_em   TIMESTAMPTZ  NOT NULL,
  usado_em    TIMESTAMPTZ,
  criado_em   TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT pk_recuperacoes_senha PRIMARY KEY (id),
  CONSTRAINT uq_recuperacoes_senha_token UNIQUE (token_hash),
  CONSTRAINT fk_recuperacoes_senha_usuario FOREIGN KEY (usuario_id)
    REFERENCES usuarios (id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT ck_recuperacoes_senha_token CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT ck_recuperacoes_senha_datas CHECK (                          -- [AV2]
    expira_em > criado_em AND (usado_em IS NULL OR usado_em >= criado_em))
);

-- Trilha de auditoria de segurança (somente inserção, ver trigger). Sem FK de propósito:
-- o registro precisa sobreviver à exclusão do usuário/ateliê e aceitar IDs de tentativas negadas.
CREATE TABLE auditoria_seguranca (
  id              UUID          NOT NULL DEFAULT gen_random_uuid(),
  tipo_evento     VARCHAR(40)   NOT NULL,
  decisao         VARCHAR(10)   NOT NULL,
  motivo          VARCHAR(40)   NOT NULL,
  operacao        VARCHAR(40)   NOT NULL,
  usuario_id      VARCHAR(100)  NOT NULL,
  atelie_id       VARCHAR(100)  NOT NULL,
  correlation_id  VARCHAR(128)  NOT NULL,
  metodo_http     VARCHAR(10)   NOT NULL,
  caminho         VARCHAR(512)  NOT NULL,
  ocorrido_em     TIMESTAMPTZ   NOT NULL,
  registrado_em   TIMESTAMPTZ   NOT NULL DEFAULT now(),
  CONSTRAINT pk_auditoria_seguranca PRIMARY KEY (id),
  CONSTRAINT ck_auditoria_decisao   CHECK (decisao IN ('DENY', 'ALLOW')),
  CONSTRAINT ck_auditoria_tipo_evento CHECK (tipo_evento IN (
    'FINANCIAL_ACCESS_DENIED', 'CURATOR_MANAGEMENT_DENIED', 'ATELIER_AUTHORIZATION_DENIED')),
  CONSTRAINT ck_auditoria_operacao CHECK (operacao IN (
    'ALTERAR_CHAVE_PIX', 'CONSULTAR_DADOS_FINANCEIROS', 'GERENCIAR_CURADORES',
    'GERENCIAR_CATALOGO', 'GERENCIAR_ETIQUETAS')),
  CONSTRAINT ck_auditoria_metodo_http CHECK (metodo_http IN ('GET', 'POST', 'PUT', 'PATCH', 'DELETE'))  -- [AV2]
);

-- =============================================================================
-- 3. Artesãos, ateliês e acervo
-- =============================================================================

-- Especialização 1:1 de usuarios (UNIQUE em usuario_id garante no máximo um perfil por usuário).
-- RESTRICT: não se apaga um usuário que tem perfil de artesão (há histórico financeiro ligado).
CREATE TABLE artesaos (
  id                       UUID          NOT NULL DEFAULT gen_random_uuid(),
  usuario_id               UUID          NOT NULL,
  biografia_cultural       TEXT          NOT NULL,
  tipo_chave_pix           VARCHAR(10)   NOT NULL,
  chave_pix_criptografada  VARCHAR(512)  NOT NULL,   -- AES-256-GCM, nunca em texto puro
  tecnica_principal        VARCHAR(80),
  ano_inicio               SMALLINT,
  foto_url                 TEXT,
  foto_alt                 VARCHAR(200),
  cover_url                TEXT,
  cover_alt                VARCHAR(200),
  criado_em                TIMESTAMPTZ   NOT NULL DEFAULT now(),
  atualizado_em            TIMESTAMPTZ   NOT NULL DEFAULT now(),
  CONSTRAINT pk_artesaos PRIMARY KEY (id),
  CONSTRAINT uq_artesaos_usuario UNIQUE (usuario_id),
  CONSTRAINT fk_artesaos_usuario FOREIGN KEY (usuario_id)
    REFERENCES usuarios (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT ck_artesaos_tipo_chave_pix CHECK (tipo_chave_pix IN ('CPF', 'EMAIL', 'TELEFONE', 'EVP')),
  CONSTRAINT ck_artesaos_ano_inicio CHECK (
    ano_inicio IS NULL OR ano_inicio BETWEEN 1900 AND EXTRACT(YEAR FROM CURRENT_DATE)::INTEGER)
);

-- Ateliê: 1:1 com o artesão titular no MVP.
CREATE TABLE atelies (
  id              UUID          NOT NULL DEFAULT gen_random_uuid(),
  artesao_id      UUID          NOT NULL,
  nome_comercial  VARCHAR(120)  NOT NULL,
  polo_cultural   VARCHAR(80)   NOT NULL,
  status          VARCHAR(10)   NOT NULL DEFAULT 'ATIVO',
  criado_em       TIMESTAMPTZ   NOT NULL DEFAULT now(),
  atualizado_em   TIMESTAMPTZ   NOT NULL DEFAULT now(),
  CONSTRAINT pk_atelies PRIMARY KEY (id),
  CONSTRAINT uq_atelies_artesao UNIQUE (artesao_id),
  CONSTRAINT fk_atelies_artesao FOREIGN KEY (artesao_id)
    REFERENCES artesaos (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT ck_atelies_status CHECK (status IN ('ATIVO', 'SUSPENSO'))
);

-- Relacionamento N:M ateliê x curador. PK composta impede vínculo duplicado.
CREATE TABLE atelies_curadores (
  atelie_id   UUID         NOT NULL,
  usuario_id  UUID         NOT NULL,
  criado_em   TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT pk_atelies_curadores PRIMARY KEY (atelie_id, usuario_id),
  CONSTRAINT fk_atelies_curadores_atelie FOREIGN KEY (atelie_id)
    REFERENCES atelies (id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_atelies_curadores_usuario FOREIGN KEY (usuario_id)
    REFERENCES usuarios (id) ON DELETE CASCADE ON UPDATE CASCADE
);

-- Endereço com dono exclusivo-ou-compartilhado: expedição do ateliê (1:1, só PE)
-- ou livro de endereços do comprador (1:N, qualquer UF).
CREATE TABLE enderecos (
  id           UUID          NOT NULL DEFAULT gen_random_uuid(),
  cep          CHAR(8)       NOT NULL,
  logradouro   VARCHAR(160)  NOT NULL,
  numero       VARCHAR(10)   NOT NULL,
  complemento  VARCHAR(80),
  bairro       VARCHAR(80)   NOT NULL,
  cidade       VARCHAR(80)   NOT NULL,
  uf           CHAR(2)       NOT NULL,
  is_padrao    BOOLEAN       NOT NULL DEFAULT false,
  atelie_id    UUID,
  usuario_id   UUID,
  criado_em    TIMESTAMPTZ   NOT NULL DEFAULT now(),
  CONSTRAINT pk_enderecos PRIMARY KEY (id),
  CONSTRAINT uq_enderecos_atelie UNIQUE (atelie_id),
  CONSTRAINT fk_enderecos_atelie FOREIGN KEY (atelie_id)
    REFERENCES atelies (id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_enderecos_usuario FOREIGN KEY (usuario_id)
    REFERENCES usuarios (id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT ck_enderecos_cep  CHECK (cep ~ '^[0-9]{8}$'),
  CONSTRAINT ck_enderecos_uf   CHECK (uf ~ '^[A-Z]{2}$' AND (atelie_id IS NULL OR uf = 'PE')),
  CONSTRAINT ck_enderecos_dono CHECK (num_nonnulls(atelie_id, usuario_id) >= 1)
);
-- No máximo um endereço principal por comprador (UNIQUE parcial).
CREATE UNIQUE INDEX uq_enderecos_usuario_padrao
  ON enderecos (usuario_id)
  WHERE usuario_id IS NOT NULL AND atelie_id IS NULL AND is_padrao = true;

-- Peça do acervo. Cubagem física obrigatória para o cálculo de frete.
CREATE TABLE pecas (
  id                  UUID           NOT NULL DEFAULT gen_random_uuid(),
  atelie_id           UUID           NOT NULL,
  titulo              VARCHAR(120)   NOT NULL,
  descricao           TEXT           NOT NULL,
  tipologia           VARCHAR(60)    NOT NULL,
  preco               NUMERIC(10,2)  NOT NULL,
  peso_gramas         INTEGER        NOT NULL,
  comprimento_cm      INTEGER        NOT NULL,
  largura_cm          INTEGER        NOT NULL,
  altura_cm           INTEGER        NOT NULL,
  is_fragil           BOOLEAN        NOT NULL DEFAULT false,
  quantidade_estoque  INTEGER        NOT NULL DEFAULT 1,
  status              status_peca    NOT NULL DEFAULT 'DISPONIVEL',
  criado_em           TIMESTAMPTZ    NOT NULL DEFAULT now(),
  atualizado_em       TIMESTAMPTZ    NOT NULL DEFAULT now(),
  -- Busca textual em português (HU-07), mantida pelo próprio SGBD.
  busca_tsv           TSVECTOR GENERATED ALWAYS AS (
                        setweight(to_tsvector('portuguese', coalesce(titulo, '')), 'A') ||
                        setweight(to_tsvector('portuguese', coalesce(descricao, '')), 'B') ||
                        setweight(to_tsvector('portuguese', coalesce(tipologia, '')), 'C')
                      ) STORED,
  CONSTRAINT pk_pecas PRIMARY KEY (id),
  -- RESTRICT: ateliê com peças publicadas não pode ser apagado (preserva histórico de vendas).
  CONSTRAINT fk_pecas_atelie FOREIGN KEY (atelie_id)
    REFERENCES atelies (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT ck_pecas_preco       CHECK (preco > 0),
  CONSTRAINT ck_pecas_peso_minimo CHECK (peso_gramas >= 50),
  CONSTRAINT ck_pecas_comprimento CHECK (comprimento_cm > 0),
  CONSTRAINT ck_pecas_largura     CHECK (largura_cm > 0),
  CONSTRAINT ck_pecas_altura      CHECK (altura_cm > 0),
  CONSTRAINT ck_pecas_estoque     CHECK (quantidade_estoque >= 0)
);

-- Entidade fraca de pecas: identificada pela peça + ordem de exibição.
CREATE TABLE fotos_peca (
  peca_id                UUID          NOT NULL,
  ordem                  SMALLINT      NOT NULL,
  url                    VARCHAR(512)  NOT NULL,
  caminho_armazenamento  VARCHAR(512)  NOT NULL,
  is_principal           BOOLEAN       NOT NULL DEFAULT false,
  criado_em              TIMESTAMPTZ   NOT NULL DEFAULT now(),
  CONSTRAINT pk_fotos_peca PRIMARY KEY (peca_id, ordem),
  CONSTRAINT fk_fotos_peca_peca FOREIGN KEY (peca_id)
    REFERENCES pecas (id) ON DELETE CASCADE ON UPDATE CASCADE,   -- foto não existe sem a peça
  CONSTRAINT ck_fotos_peca_ordem CHECK (ordem >= 0)
);
-- No máximo uma foto principal por peça.
CREATE UNIQUE INDEX uq_fotos_peca_principal ON fotos_peca (peca_id) WHERE is_principal;

-- =============================================================================
-- 4. Reserva de estoque (HU-06)
-- =============================================================================

-- Cabeçalho da operação de reserva; idempotente por comprador + chave.
CREATE TABLE reservas_grupos (
  id               UUID          NOT NULL DEFAULT gen_random_uuid(),
  usuario_id       UUID          NOT NULL,
  idempotency_key  VARCHAR(128)  NOT NULL,
  payload_hash     CHAR(64)      NOT NULL,
  criado_em        TIMESTAMPTZ   NOT NULL DEFAULT now(),
  CONSTRAINT pk_reservas_grupos PRIMARY KEY (id),
  CONSTRAINT uq_reservas_grupos_idempotencia UNIQUE (usuario_id, idempotency_key),
  CONSTRAINT fk_reservas_grupos_usuario FOREIGN KEY (usuario_id)
    REFERENCES usuarios (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT ck_reservas_grupos_idempotency_key CHECK (char_length(btrim(idempotency_key)) > 0),
  CONSTRAINT ck_reservas_grupos_payload_hash   CHECK (payload_hash ~ '^[0-9a-f]{64}$')
);

-- Reserva temporária de unidades de uma peça.
CREATE TABLE reservas (
  id                    UUID            NOT NULL DEFAULT gen_random_uuid(),
  grupo_id              UUID            NOT NULL,
  usuario_id            UUID            NOT NULL,
  peca_id               UUID            NOT NULL,
  quantidade            INTEGER         NOT NULL,
  status                status_reserva  NOT NULL DEFAULT 'ATIVA',
  idempotency_key       VARCHAR(128)    NOT NULL,
  criado_em             TIMESTAMPTZ     NOT NULL DEFAULT now(),
  expira_em             TIMESTAMPTZ     NOT NULL,
  atualizado_em         TIMESTAMPTZ     NOT NULL DEFAULT now(),
  finalizado_em         TIMESTAMPTZ,
  estoque_devolvido_em  TIMESTAMPTZ,
  CONSTRAINT pk_reservas PRIMARY KEY (id),
  CONSTRAINT uq_reservas_grupo_peca UNIQUE (grupo_id, peca_id),
  CONSTRAINT uq_reservas_idempotencia UNIQUE (usuario_id, idempotency_key, peca_id),
  CONSTRAINT fk_reservas_grupo FOREIGN KEY (grupo_id)
    REFERENCES reservas_grupos (id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_reservas_usuario FOREIGN KEY (usuario_id)
    REFERENCES usuarios (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_reservas_peca FOREIGN KEY (peca_id)
    REFERENCES pecas (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT ck_reservas_quantidade CHECK (quantidade > 0),
  CONSTRAINT ck_reservas_expira_em  CHECK (expira_em > criado_em),
  CONSTRAINT ck_reservas_idempotency_key CHECK (char_length(btrim(idempotency_key)) > 0),
  -- Máquina de estados: cada status exige exatamente os carimbos de tempo correspondentes.
  CONSTRAINT ck_reservas_ciclo_vida CHECK (
       (status = 'ATIVA'      AND finalizado_em IS NULL     AND estoque_devolvido_em IS NULL)
    OR (status = 'CONFIRMADA' AND finalizado_em IS NOT NULL AND estoque_devolvido_em IS NULL)
    OR (status IN ('CANCELADA', 'EXPIRADA')
                              AND finalizado_em IS NOT NULL AND estoque_devolvido_em IS NOT NULL))
);

-- =============================================================================
-- 5. Pedido, pagamento e integração (HU-10)
-- =============================================================================

CREATE TABLE pedidos (
  id                         UUID              NOT NULL DEFAULT gen_random_uuid(),
  codigo_pedido              VARCHAR(32)       NOT NULL,
  usuario_id                 UUID              NOT NULL,
  reserva_grupo_id           UUID              NOT NULL,
  endereco_entrega_id        UUID,
  endereco_entrega_snapshot  JSONB             NOT NULL,   -- cópia imutável do endereço no momento da compra
  fretes_por_origem          JSONB             NOT NULL,
  itens_snapshot             JSONB             NOT NULL,
  valor_total_pecas          NUMERIC(10,2)     NOT NULL,
  valor_total_frete          NUMERIC(10,2)     NOT NULL,
  valor_total_pedido         NUMERIC(10,2)     NOT NULL,
  status                     status_pedido     NOT NULL DEFAULT 'PENDENTE_PAGAMENTO',
  metodo_pagamento           metodo_pagamento  NOT NULL,
  idempotency_key            VARCHAR(128)      NOT NULL,
  payload_hash               CHAR(64)          NOT NULL,
  subpedidos_gerados         BOOLEAN           NOT NULL DEFAULT false,
  subpedidos_gerados_em      TIMESTAMPTZ,
  pago_em                    TIMESTAMPTZ,
  cancelado_em               TIMESTAMPTZ,
  reconciliacao_motivo       VARCHAR(500),
  criado_em                  TIMESTAMPTZ       NOT NULL DEFAULT now(),
  atualizado_em              TIMESTAMPTZ       NOT NULL DEFAULT now(),
  CONSTRAINT pk_pedidos PRIMARY KEY (id),
  CONSTRAINT uq_pedidos_codigo UNIQUE (codigo_pedido),
  CONSTRAINT uq_pedidos_idempotencia UNIQUE (usuario_id, idempotency_key),
  CONSTRAINT fk_pedidos_usuario FOREIGN KEY (usuario_id)
    REFERENCES usuarios (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_pedidos_reserva_grupo FOREIGN KEY (reserva_grupo_id)
    REFERENCES reservas_grupos (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  -- SET NULL: o comprador pode apagar o endereço; o pedido mantém o snapshot.
  CONSTRAINT fk_pedidos_endereco_entrega FOREIGN KEY (endereco_entrega_id)
    REFERENCES enderecos (id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT ck_pedidos_codigo          CHECK (char_length(btrim(codigo_pedido)) > 0),
  CONSTRAINT ck_pedidos_idempotency_key CHECK (char_length(btrim(idempotency_key)) > 0),
  CONSTRAINT ck_pedidos_payload_hash    CHECK (payload_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT ck_pedidos_valores CHECK (
    valor_total_pecas > 0 AND valor_total_frete >= 0 AND valor_total_pedido > 0),
  CONSTRAINT ck_pedidos_soma_exata CHECK (valor_total_pedido = valor_total_pecas + valor_total_frete),
  CONSTRAINT ck_pedidos_ciclo_vida CHECK (
       (status = 'PENDENTE_PAGAMENTO' AND pago_em IS NULL)
    OR (status = 'APROVADO'           AND pago_em IS NOT NULL)
    OR (status = 'RECONCILIACAO_ESTORNO' AND pago_em IS NOT NULL
        AND reconciliacao_motivo IS NOT NULL AND char_length(btrim(reconciliacao_motivo)) > 0)
    OR (status IN ('RECUSADO', 'EXPIRADO', 'CANCELADO') AND pago_em IS NULL)),
  CONSTRAINT ck_pedidos_datas CHECK (pago_em IS NULL OR pago_em >= criado_em)   -- [AV2]
);
-- Um grupo de reservas só pode estar ligado a um pedido "vivo" por vez.
CREATE UNIQUE INDEX uq_pedidos_reserva_grupo_ativo
  ON pedidos (reserva_grupo_id)
  WHERE status IN ('PENDENTE_PAGAMENTO', 'APROVADO', 'RECONCILIACAO_ESTORNO');

-- Tentativa de captura financeira. Nunca guarda número completo do cartão nem CVV.
CREATE TABLE pagamentos (
  id                      UUID              NOT NULL DEFAULT gen_random_uuid(),
  pedido_id               UUID              NOT NULL,
  gateway                 VARCHAR(40)       NOT NULL,
  ambiente                VARCHAR(20)       NOT NULL DEFAULT 'sandbox',
  metodo                  metodo_pagamento  NOT NULL,
  status                  status_pagamento  NOT NULL DEFAULT 'CRIADO',
  valor                   NUMERIC(10,2)     NOT NULL,
  idempotency_key         VARCHAR(128)      NOT NULL,
  external_payment_id     VARCHAR(128),
  gateway_status_raw      VARCHAR(64),
  gateway_status_detail   VARCHAR(120),
  expira_em               TIMESTAMPTZ,
  gateway_expira_em       TIMESTAMPTZ,
  pix_copia_e_cola        TEXT,
  pix_qr_code_base64      TEXT,
  pix_ticket_url          VARCHAR(512),
  cartao_bandeira         VARCHAR(32),
  cartao_ultimos_digitos  CHAR(4),
  parcelas                SMALLINT          NOT NULL DEFAULT 1,
  erro_sanitizado         VARCHAR(500),
  criado_em               TIMESTAMPTZ       NOT NULL DEFAULT now(),
  aprovado_em             TIMESTAMPTZ,
  recusado_em             TIMESTAMPTZ,
  atualizado_em           TIMESTAMPTZ       NOT NULL DEFAULT now(),
  CONSTRAINT pk_pagamentos PRIMARY KEY (id),
  CONSTRAINT uq_pagamentos_idempotency_key UNIQUE (idempotency_key),
  -- RESTRICT: pedido com pagamento registrado não pode ser apagado (rastreabilidade financeira).
  CONSTRAINT fk_pagamentos_pedido FOREIGN KEY (pedido_id)
    REFERENCES pedidos (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT ck_pagamentos_gateway  CHECK (char_length(btrim(gateway)) > 0),
  CONSTRAINT ck_pagamentos_ambiente CHECK (ambiente IN ('sandbox', 'production')),
  CONSTRAINT ck_pagamentos_idempotency_key CHECK (char_length(btrim(idempotency_key)) > 0),
  CONSTRAINT ck_pagamentos_valor    CHECK (valor > 0),
  CONSTRAINT ck_pagamentos_parcelas CHECK (parcelas BETWEEN 1 AND 12),
  CONSTRAINT ck_pagamentos_cartao_ultimos_digitos CHECK (
    cartao_ultimos_digitos IS NULL OR cartao_ultimos_digitos ~ '^[0-9]{4}$'),
  CONSTRAINT ck_pagamentos_pix_campos CHECK (
       (metodo = 'CARTAO_CREDITO' AND pix_copia_e_cola IS NULL AND pix_qr_code_base64 IS NULL)
    OR (metodo = 'PIX')),
  CONSTRAINT ck_pagamentos_ciclo_vida CHECK (
       (status = 'APROVADO' AND aprovado_em IS NOT NULL)
    OR (status = 'RECUSADO' AND recusado_em IS NOT NULL)
    OR (status IN ('CRIADO', 'PENDENTE', 'EXPIRADO', 'CANCELADO', 'ESTORNADO', 'ERRO_COMUNICACAO')))
);
CREATE UNIQUE INDEX uq_pagamentos_gateway_external_id
  ON pagamentos (gateway, external_payment_id) WHERE external_payment_id IS NOT NULL;
-- No máximo um pagamento em andamento/aprovado por pedido (evita cobrança dupla).
CREATE UNIQUE INDEX uq_pagamentos_pedido_ativo
  ON pagamentos (pedido_id) WHERE status IN ('CRIADO', 'PENDENTE', 'APROVADO');

-- Deduplicação de webhooks do gateway (o mesmo evento nunca é processado duas vezes).
CREATE TABLE webhooks_pagamento (
  id                    UUID                          NOT NULL DEFAULT gen_random_uuid(),
  gateway               VARCHAR(40)                   NOT NULL,
  evento_externo_id     VARCHAR(160)                  NOT NULL,
  tipo_evento           VARCHAR(80)                   NOT NULL,
  external_payment_id   VARCHAR(128),
  pagamento_id          UUID,
  assinatura_valida     BOOLEAN                       NOT NULL DEFAULT false,
  status_processamento  status_processamento_webhook  NOT NULL DEFAULT 'RECEBIDO',
  payload_hash          CHAR(64)                      NOT NULL,
  resumo_auditoria      JSONB,
  erro_sanitizado       VARCHAR(500),
  recebido_em           TIMESTAMPTZ                   NOT NULL DEFAULT now(),
  processado_em         TIMESTAMPTZ,
  CONSTRAINT pk_webhooks_pagamento PRIMARY KEY (id),
  CONSTRAINT uq_webhooks_pagamento_evento UNIQUE (gateway, evento_externo_id),
  CONSTRAINT fk_webhooks_pagamento_pagamento FOREIGN KEY (pagamento_id)
    REFERENCES pagamentos (id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT ck_webhooks_gateway      CHECK (char_length(btrim(gateway)) > 0),
  CONSTRAINT ck_webhooks_evento_id    CHECK (char_length(btrim(evento_externo_id)) > 0),
  CONSTRAINT ck_webhooks_tipo_evento  CHECK (char_length(btrim(tipo_evento)) > 0),
  CONSTRAINT ck_webhooks_payload_hash CHECK (payload_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT ck_webhooks_datas CHECK (processado_em IS NULL OR processado_em >= recebido_em)  -- [AV2]
);

-- Outbox transacional: evento gravado na mesma transação da aprovação do pagamento.
CREATE TABLE outbox_eventos_notificacao (
  id                     UUID                  NOT NULL DEFAULT gen_random_uuid(),
  tipo_evento            VARCHAR(80)           NOT NULL,
  aggregate_id           UUID                  NOT NULL,
  idempotency_key        VARCHAR(160)          NOT NULL,
  payload                JSONB                 NOT NULL,
  status                 status_evento_outbox  NOT NULL DEFAULT 'PENDENTE',
  tentativas_publicacao  INTEGER               NOT NULL DEFAULT 0,
  erro_sanitizado        VARCHAR(500),
  criado_em              TIMESTAMPTZ           NOT NULL DEFAULT now(),
  publicado_em           TIMESTAMPTZ,
  atualizado_em          TIMESTAMPTZ           NOT NULL DEFAULT now(),
  CONSTRAINT pk_outbox_eventos_notificacao PRIMARY KEY (id),
  CONSTRAINT uq_outbox_idempotency_key UNIQUE (idempotency_key),
  CONSTRAINT ck_outbox_tipo_evento     CHECK (char_length(btrim(tipo_evento)) > 0),
  CONSTRAINT ck_outbox_idempotency_key CHECK (char_length(btrim(idempotency_key)) > 0),
  CONSTRAINT ck_outbox_tentativas      CHECK (tentativas_publicacao >= 0),
  CONSTRAINT ck_outbox_ciclo_vida CHECK (
       (status = 'PUBLICADO' AND publicado_em IS NOT NULL)
    OR (status IN ('PENDENTE', 'FALHA') AND publicado_em IS NULL)),
  CONSTRAINT ck_outbox_datas CHECK (publicado_em IS NULL OR publicado_em >= criado_em)  -- [AV2]
);

-- =============================================================================
-- 6. Logística, repasse e pós-venda (HU-12, HU-14, HU-15, HU-16)
-- =============================================================================

-- Subpedido: o pedido consolidado é desmembrado por ateliê de origem.
CREATE TABLE subpedidos (
  id                                 UUID                     NOT NULL DEFAULT gen_random_uuid(),
  pedido_id                          UUID                     NOT NULL,
  atelie_id                          UUID                     NOT NULL,
  valor_pecas_subpedido              NUMERIC(10,2)            NOT NULL,
  valor_frete_subpedido              NUMERIC(10,2)            NOT NULL,
  valor_total_subpedido              NUMERIC(10,2)            NOT NULL,
  contem_peca_fragil                 BOOLEAN                  NOT NULL DEFAULT false,
  guia_fragil_aceito                 BOOLEAN                  NOT NULL DEFAULT false,
  guia_fragil_aceito_em              TIMESTAMPTZ,
  guia_fragil_aceito_por_usuario_id  UUID,
  etiqueta_codigo                    VARCHAR(80),
  etiqueta_valor_seguro              NUMERIC(10,2),
  etiqueta_emitida_em                TIMESTAMPTZ,
  status_logistico                   status_logistico         NOT NULL DEFAULT 'AGUARDANDO_POSTAGEM',
  status_repasse                     status_repasse_custodia  NOT NULL DEFAULT 'RETIDO_EM_CUSTODIA',
  codigo_rastreio                    VARCHAR(80),
  data_limite_postagem               TIMESTAMPTZ              NOT NULL,
  data_postagem                      TIMESTAMPTZ,
  data_entrega                       TIMESTAMPTZ,
  devolucao_status                   status_devolucao_cdc,
  devolucao_solicitada_em            TIMESTAMPTZ,
  codigo_postagem_reversa            VARCHAR(80),
  prazo_postagem_reversa_em          TIMESTAMPTZ,
  codigo_rastreio_reverso            VARCHAR(80),
  devolucao_retorno_confirmado_em    TIMESTAMPTZ,
  devolucao_repasse_congelado        BOOLEAN                  NOT NULL DEFAULT false,
  devolucao_repasse_cancelado        BOOLEAN                  NOT NULL DEFAULT false,
  valor_estorno_devolucao            NUMERIC(10,2),
  referencia_estorno_devolucao       VARCHAR(120),
  devolucao_observacao_comprador     VARCHAR(500),
  criado_em                          TIMESTAMPTZ              NOT NULL DEFAULT now(),
  atualizado_em                      TIMESTAMPTZ              NOT NULL DEFAULT now(),
  CONSTRAINT pk_subpedidos PRIMARY KEY (id),
  CONSTRAINT uq_subpedidos_pedido_atelie UNIQUE (pedido_id, atelie_id),   -- um subpedido por ateliê
  CONSTRAINT uq_subpedidos_codigo_postagem_reversa UNIQUE (codigo_postagem_reversa),
  CONSTRAINT fk_subpedidos_pedido FOREIGN KEY (pedido_id)
    REFERENCES pedidos (id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_subpedidos_atelie FOREIGN KEY (atelie_id)
    REFERENCES atelies (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_subpedidos_guia_aceito_por FOREIGN KEY (guia_fragil_aceito_por_usuario_id)
    REFERENCES usuarios (id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT ck_subpedidos_valor_pecas CHECK (valor_pecas_subpedido > 0),
  CONSTRAINT ck_subpedidos_valor_frete CHECK (valor_frete_subpedido >= 0),
  CONSTRAINT ck_subpedidos_valor_total CHECK (
    valor_total_subpedido = valor_pecas_subpedido + valor_frete_subpedido),
  CONSTRAINT ck_subpedidos_guia_fragil_aceito CHECK (
       (guia_fragil_aceito = false AND guia_fragil_aceito_em IS NULL)
    OR (guia_fragil_aceito = true  AND guia_fragil_aceito_em IS NOT NULL)),
  -- Trava logística: peça frágil só ganha etiqueta depois do aceite do guia de embalagem.
  CONSTRAINT ck_subpedidos_etiqueta_fragil_trava CHECK (
    etiqueta_emitida_em IS NULL OR contem_peca_fragil = false OR guia_fragil_aceito = true),
  CONSTRAINT ck_subpedidos_valor_estorno_devolucao CHECK (
    valor_estorno_devolucao IS NULL OR valor_estorno_devolucao >= 0),
  CONSTRAINT ck_subpedidos_devolucao_estorno_consistencia CHECK (
    devolucao_status <> 'CONCLUIDA_ESTORNADA'
    OR (devolucao_retorno_confirmado_em IS NOT NULL
        AND valor_estorno_devolucao IS NOT NULL AND devolucao_repasse_cancelado = true)),
  CONSTRAINT ck_subpedidos_datas_entrega CHECK (                              -- [AV2]
    data_entrega IS NULL OR (data_postagem IS NOT NULL AND data_entrega >= data_postagem))
);

-- Itens do subpedido: associativa N:M subpedido x peça, com snapshot histórico de preço.
CREATE TABLE itens_subpedido (
  subpedido_id                   UUID           NOT NULL,
  peca_id                        UUID           NOT NULL,
  titulo_historico               VARCHAR(120)   NOT NULL,
  quantidade                     INTEGER        NOT NULL,
  is_fragil_historico            BOOLEAN        NOT NULL DEFAULT false,
  preco_unitario_historico       NUMERIC(10,2)  NOT NULL,
  comissao_plataforma_historica  NUMERIC(10,2)  NOT NULL,
  criado_em                      TIMESTAMPTZ    NOT NULL DEFAULT now(),
  CONSTRAINT pk_itens_subpedido PRIMARY KEY (subpedido_id, peca_id),
  CONSTRAINT fk_itens_subpedido_subpedido FOREIGN KEY (subpedido_id)
    REFERENCES subpedidos (id) ON DELETE CASCADE ON UPDATE CASCADE,
  -- RESTRICT: peça já vendida não pode sumir do catálogo (deve ser ARQUIVADA).
  CONSTRAINT fk_itens_subpedido_peca FOREIGN KEY (peca_id)
    REFERENCES pecas (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT ck_itens_subpedido_quantidade        CHECK (quantidade > 0),
  CONSTRAINT ck_itens_subpedido_preco_historico   CHECK (preco_unitario_historico >= 0),
  CONSTRAINT ck_itens_subpedido_comissao_historica CHECK (comissao_plataforma_historica >= 0)
);

-- Repasse ao artesão (custódia D+7 e liquidação via Pix). 1:1 com subpedido.
CREATE TABLE repasses_pix (
  id                                UUID                NOT NULL DEFAULT gen_random_uuid(),
  subpedido_id                      UUID                NOT NULL,
  atelie_id                         UUID                NOT NULL,
  artesao_id                        UUID                NOT NULL,
  valor_bruto_pecas                 NUMERIC(10,2)       NOT NULL,
  taxa_comissao_percentual          NUMERIC(5,2)        NOT NULL,
  valor_comissao_plataforma         NUMERIC(10,2)       NOT NULL,
  valor_liquido_artesao             NUMERIC(10,2)       NOT NULL,
  tipo_chave_pix_snapshot           VARCHAR(40)         NOT NULL,
  chave_pix_criptografada_snapshot  VARCHAR(512)        NOT NULL,
  status                            status_repasse_pix  NOT NULL DEFAULT 'RETIDO_EM_CUSTODIA',
  data_entrega_confirmada           TIMESTAMPTZ,
  data_previsao_liberacao           TIMESTAMPTZ,
  idempotency_key                   VARCHAR(128)        NOT NULL,
  codigo_end_to_end_bacen           VARCHAR(64),
  liquidado_em                      TIMESTAMPTZ,
  motivo_congelamento               VARCHAR(255),
  congelado_em                      TIMESTAMPTZ,
  criado_em                         TIMESTAMPTZ         NOT NULL DEFAULT now(),
  atualizado_em                     TIMESTAMPTZ         NOT NULL DEFAULT now(),
  CONSTRAINT pk_repasses_pix PRIMARY KEY (id),
  CONSTRAINT uq_repasses_pix_subpedido UNIQUE (subpedido_id),
  CONSTRAINT uq_repasses_pix_idempotency_key UNIQUE (idempotency_key),
  CONSTRAINT uq_repasses_pix_end_to_end UNIQUE (codigo_end_to_end_bacen),
  CONSTRAINT fk_repasses_pix_subpedido FOREIGN KEY (subpedido_id)
    REFERENCES subpedidos (id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_repasses_pix_atelie FOREIGN KEY (atelie_id)
    REFERENCES atelies (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_repasses_pix_artesao FOREIGN KEY (artesao_id)
    REFERENCES artesaos (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT ck_repasses_pix_valor_bruto    CHECK (valor_bruto_pecas > 0),
  CONSTRAINT ck_repasses_pix_taxa_comissao  CHECK (taxa_comissao_percentual BETWEEN 0 AND 50),
  CONSTRAINT ck_repasses_pix_valor_comissao CHECK (valor_comissao_plataforma >= 0),
  CONSTRAINT ck_repasses_pix_valor_liquido  CHECK (
    valor_liquido_artesao >= 0
    AND valor_liquido_artesao = valor_bruto_pecas - valor_comissao_plataforma),
  -- Só se considera liquidado com o comprovante do Banco Central.
  CONSTRAINT ck_repasses_pix_liquidado_bacen CHECK (
    status <> 'LIQUIDADO_PIX' OR (codigo_end_to_end_bacen IS NOT NULL AND liquidado_em IS NOT NULL)),
  CONSTRAINT ck_repasses_pix_datas CHECK (                                    -- [AV2]
    data_previsao_liberacao IS NULL OR data_entrega_confirmada IS NULL
    OR data_previsao_liberacao >= data_entrega_confirmada)
);

-- Disputa por avaria no transporte (janela de 48h) e arbitragem administrativa. 1:1 com subpedido.
CREATE TABLE disputas (
  id                          UUID            NOT NULL DEFAULT gen_random_uuid(),
  subpedido_id                UUID            NOT NULL,
  comprador_id                UUID            NOT NULL,
  motivo                      VARCHAR(120)    NOT NULL,
  descricao                   TEXT            NOT NULL,
  fotos_evidencia             JSONB           NOT NULL,
  status                      status_disputa  NOT NULL DEFAULT 'ABERTA',
  prazo_limite_horas          SMALLINT        NOT NULL DEFAULT 48,
  aberta_em                   TIMESTAMPTZ     NOT NULL DEFAULT now(),
  laudo_administrativo        TEXT,
  embalagem_adequada          BOOLEAN,
  dano_transportadora         BOOLEAN,
  arbitrada_por_usuario_id    UUID,
  arbitrada_em                TIMESTAMPTZ,
  valor_reembolso_comprador   NUMERIC(10,2),
  status_reembolso_gateway    VARCHAR(40),
  referencia_estorno_gateway  VARCHAR(120),
  coberto_por_seguro_carga    BOOLEAN         NOT NULL DEFAULT false,
  criado_em                   TIMESTAMPTZ     NOT NULL DEFAULT now(),
  atualizado_em               TIMESTAMPTZ     NOT NULL DEFAULT now(),
  CONSTRAINT pk_disputas PRIMARY KEY (id),
  CONSTRAINT uq_disputas_subpedido UNIQUE (subpedido_id),
  CONSTRAINT fk_disputas_subpedido FOREIGN KEY (subpedido_id)
    REFERENCES subpedidos (id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_disputas_comprador FOREIGN KEY (comprador_id)
    REFERENCES usuarios (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_disputas_arbitrada_por FOREIGN KEY (arbitrada_por_usuario_id)
    REFERENCES usuarios (id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT ck_disputas_prazo_limite    CHECK (prazo_limite_horas = 48),
  CONSTRAINT ck_disputas_valor_reembolso CHECK (
    valor_reembolso_comprador IS NULL OR valor_reembolso_comprador >= 0),
  CONSTRAINT ck_disputas_arbitragem_consistencia CHECK (
       (status IN ('ABERTA', 'EM_ANALISE') AND arbitrada_em IS NULL)
    OR (status IN ('RESOLVIDA_SEGURO_FAVORAVEL', 'RESOLVIDA_REJEITADA')
        AND arbitrada_em IS NOT NULL AND laudo_administrativo IS NOT NULL)),
  CONSTRAINT ck_disputas_datas CHECK (arbitrada_em IS NULL OR arbitrada_em >= aberta_em)  -- [AV2]
);

-- =============================================================================
-- 7. Notificações transacionais (HU-17)
-- =============================================================================
-- pedido_id e subpedido_id ficam sem FK no app: o log deve sobreviver à remoção do pedido.
CREATE TABLE logs_notificacoes (
  id                    UUID                NOT NULL DEFAULT gen_random_uuid(),
  evento_origem         VARCHAR(80)         NOT NULL,
  pedido_id             UUID,
  subpedido_id          UUID,
  usuario_id            UUID,
  atelie_id             UUID,
  destinatario          VARCHAR(160)        NOT NULL,   -- sempre mascarado
  canal                 canal_notificacao   NOT NULL,
  template              VARCHAR(80)         NOT NULL,
  status                status_notificacao  NOT NULL DEFAULT 'ENFILEIRADA',
  tentativas            INTEGER             NOT NULL DEFAULT 0,
  max_tentativas        INTEGER             NOT NULL DEFAULT 3,
  provedor              VARCHAR(40),
  provedor_mensagem_id  VARCHAR(160),
  erro_codigo           VARCHAR(64),
  erro_sanitizado       VARCHAR(500),
  idempotency_key       VARCHAR(160)        NOT NULL,
  job_id                VARCHAR(160),
  correlation_id        VARCHAR(128),
  criado_em             TIMESTAMPTZ         NOT NULL DEFAULT now(),
  ultima_tentativa_em   TIMESTAMPTZ,
  proxima_tentativa_em  TIMESTAMPTZ,
  enviado_em            TIMESTAMPTZ,
  atualizado_em         TIMESTAMPTZ         NOT NULL DEFAULT now(),
  CONSTRAINT pk_logs_notificacoes PRIMARY KEY (id),
  CONSTRAINT uq_logs_notificacoes_idempotency_key UNIQUE (idempotency_key),
  CONSTRAINT fk_logs_notificacoes_usuario FOREIGN KEY (usuario_id)
    REFERENCES usuarios (id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_logs_notificacoes_atelie FOREIGN KEY (atelie_id)
    REFERENCES atelies (id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT ck_logs_notificacoes_evento_origem   CHECK (char_length(btrim(evento_origem)) > 0),
  CONSTRAINT ck_logs_notificacoes_destinatario    CHECK (char_length(btrim(destinatario)) > 0),
  CONSTRAINT ck_logs_notificacoes_template        CHECK (char_length(btrim(template)) > 0),
  CONSTRAINT ck_logs_notificacoes_idempotency_key CHECK (char_length(btrim(idempotency_key)) > 0),
  CONSTRAINT ck_logs_notificacoes_tentativas CHECK (
    tentativas >= 0 AND max_tentativas >= 1 AND tentativas <= max_tentativas),
  CONSTRAINT ck_logs_notificacoes_ciclo_vida CHECK (
       (status = 'ENFILEIRADA' AND enviado_em IS NULL)
    OR (status = 'PROCESSANDO' AND enviado_em IS NULL AND ultima_tentativa_em IS NOT NULL AND tentativas >= 1)
    OR (status = 'ENVIADA' AND enviado_em IS NOT NULL AND ultima_tentativa_em IS NOT NULL
        AND tentativas >= 1 AND erro_sanitizado IS NULL AND proxima_tentativa_em IS NULL)
    OR (status = 'FALHA_TRANSITORIA' AND enviado_em IS NULL AND ultima_tentativa_em IS NOT NULL AND tentativas >= 1)
    OR (status = 'FALHA_PERMANENTE' AND enviado_em IS NULL AND ultima_tentativa_em IS NOT NULL
        AND tentativas >= 1 AND proxima_tentativa_em IS NULL)
    OR (status = 'IGNORADA' AND enviado_em IS NULL AND proxima_tentativa_em IS NULL))
);

-- =============================================================================
-- 8. Triggers de imutabilidade (regras que um CHECK não consegue expressar,
--    porque comparam o valor antigo com o novo)
-- =============================================================================

-- Auditoria é somente inserção: UPDATE, DELETE e TRUNCATE são bloqueados.
CREATE FUNCTION fn_auditoria_somente_insercao() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'auditoria_seguranca é somente inserção: % não é permitido', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;
CREATE TRIGGER tg_auditoria_bloqueia_alteracao
  BEFORE UPDATE OR DELETE ON auditoria_seguranca
  FOR EACH ROW EXECUTE FUNCTION fn_auditoria_somente_insercao();
CREATE TRIGGER tg_auditoria_bloqueia_truncate
  BEFORE TRUNCATE ON auditoria_seguranca
  FOR EACH STATEMENT EXECUTE FUNCTION fn_auditoria_somente_insercao();

-- Valores financeiros do subpedido não mudam depois de gerados.
CREATE FUNCTION fn_protege_valores_subpedido() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.pedido_id             IS DISTINCT FROM OLD.pedido_id
  OR NEW.atelie_id             IS DISTINCT FROM OLD.atelie_id
  OR NEW.valor_pecas_subpedido IS DISTINCT FROM OLD.valor_pecas_subpedido
  OR NEW.valor_frete_subpedido IS DISTINCT FROM OLD.valor_frete_subpedido
  OR NEW.valor_total_subpedido IS DISTINCT FROM OLD.valor_total_subpedido THEN
    RAISE EXCEPTION 'Valores históricos de subpedidos são imutáveis após a geração.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER tg_subpedidos_protege_valores
  BEFORE UPDATE ON subpedidos
  FOR EACH ROW EXECUTE FUNCTION fn_protege_valores_subpedido();

-- Itens de subpedido são um snapshot: nenhum UPDATE é permitido.
CREATE FUNCTION fn_bloqueia_update_item_subpedido() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'itens_subpedido possui valores históricos imutáveis: UPDATE não é permitido.'
    USING ERRCODE = 'insufficient_privilege';
END;
$$;
CREATE TRIGGER tg_itens_subpedido_bloqueia_update
  BEFORE UPDATE ON itens_subpedido
  FOR EACH ROW EXECUTE FUNCTION fn_bloqueia_update_item_subpedido();

-- Snapshot da chave Pix e valores do repasse não mudam depois de criados.
CREATE FUNCTION fn_protege_snapshot_repasse_pix() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.subpedido_id                     IS DISTINCT FROM OLD.subpedido_id
  OR NEW.valor_bruto_pecas                IS DISTINCT FROM OLD.valor_bruto_pecas
  OR NEW.taxa_comissao_percentual         IS DISTINCT FROM OLD.taxa_comissao_percentual
  OR NEW.valor_comissao_plataforma        IS DISTINCT FROM OLD.valor_comissao_plataforma
  OR NEW.valor_liquido_artesao            IS DISTINCT FROM OLD.valor_liquido_artesao
  OR NEW.tipo_chave_pix_snapshot          IS DISTINCT FROM OLD.tipo_chave_pix_snapshot
  OR NEW.chave_pix_criptografada_snapshot IS DISTINCT FROM OLD.chave_pix_criptografada_snapshot
  OR NEW.idempotency_key                  IS DISTINCT FROM OLD.idempotency_key THEN
    RAISE EXCEPTION 'Snapshot da Chave Pix e valores financeiros de repasses_pix são imutáveis.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER tg_repasses_pix_protege_snapshot
  BEFORE UPDATE ON repasses_pix
  FOR EACH ROW EXECUTE FUNCTION fn_protege_snapshot_repasse_pix();

-- =============================================================================
-- 9. Índices de apoio (FKs e consultas frequentes do app)
-- =============================================================================
CREATE INDEX ix_atelies_polo_cultural        ON atelies (polo_cultural);
CREATE INDEX ix_atelies_curadores_usuario    ON atelies_curadores (usuario_id);
CREATE INDEX ix_enderecos_usuario            ON enderecos (usuario_id);
CREATE INDEX ix_pecas_atelie                 ON pecas (atelie_id);
CREATE INDEX ix_pecas_status                 ON pecas (status);
CREATE INDEX ix_pecas_tipologia              ON pecas (tipologia);
CREATE INDEX ix_pecas_busca_tsv              ON pecas USING GIN (busca_tsv);
CREATE INDEX ix_recuperacoes_senha_usuario   ON recuperacoes_senha (usuario_id);
CREATE INDEX ix_auditoria_atelie_ocorrido    ON auditoria_seguranca (atelie_id, ocorrido_em);
CREATE INDEX ix_auditoria_usuario_ocorrido   ON auditoria_seguranca (usuario_id, ocorrido_em);
CREATE INDEX ix_reservas_peca_status         ON reservas (peca_id, status);
CREATE INDEX ix_reservas_status_expira       ON reservas (status, expira_em);
CREATE INDEX ix_pedidos_usuario_criado       ON pedidos (usuario_id, criado_em);
CREATE INDEX ix_pedidos_status_criado        ON pedidos (status, criado_em);
CREATE INDEX ix_pagamentos_pedido_criado     ON pagamentos (pedido_id, criado_em);
CREATE INDEX ix_webhooks_pagamento_pagamento ON webhooks_pagamento (pagamento_id, recebido_em);
CREATE INDEX ix_outbox_status_criado         ON outbox_eventos_notificacao (status, criado_em);
CREATE INDEX ix_subpedidos_atelie_status     ON subpedidos (atelie_id, status_logistico);
CREATE INDEX ix_itens_subpedido_peca         ON itens_subpedido (peca_id);
CREATE INDEX ix_repasses_pix_atelie_status   ON repasses_pix (atelie_id, status);
CREATE INDEX ix_disputas_comprador_status    ON disputas (comprador_id, status);
CREATE INDEX ix_logs_notificacoes_status     ON logs_notificacoes (status, criado_em);

COMMIT;
