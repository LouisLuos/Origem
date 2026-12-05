-- =============================================================================
-- Projeto Origem — AV2 · Povoamento inicial (DML)
-- Rodar DEPOIS do ddl.sql:  psql -d origem -v ON_ERROR_STOP=1 -f seed_dml.sql
-- -----------------------------------------------------------------------------
-- Dados fictícios, coerentes entre si e com todas as restrições do DDL.
-- UUIDs fixos para que as FKs fiquem legíveis (prefixo = tabela):
--   1… usuarios · 2… artesaos · 3… atelies · 4… pecas · 5… enderecos
--   6… reservas · 7… pedidos/pagamentos · 8… subpedidos/repasses/disputas · 9… auth/logs
-- Senha de todos os usuários: Origem@2026 (hash bcrypt, custo 12).
-- Valores monetários: comissão da plataforma de 12% (TAXA_COMISSAO_PADRAO_PERCENTUAL do app).
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- usuarios (9): 3 artesãos, 3 compradores, 1 administrador, 2 curadores
-- -----------------------------------------------------------------------------
INSERT INTO usuarios (id, nome, email, cpf_cnpj, telefone_whatsapp, senha_hash, status, criado_em) VALUES
  ('10000000-0000-4000-8000-000000000101', 'Severino Alves do Barro',  'artesao.ceramica@origem.demo', '11122233344', '81991001001', '$2b$12$wQr/O2yWO258FShoNM7QIOEnPfci7mNg9ospk3rnrlNcsmErRhyM2', 'ATIVO', '2026-10-01 09:00-03'),
  ('10000000-0000-4000-8000-000000000102', 'Quitéria Lima da Xilo',    'artesao.xilo@origem.demo',     '55566677788', '81992002002', '$2b$12$wQr/O2yWO258FShoNM7QIOEnPfci7mNg9ospk3rnrlNcsmErRhyM2', 'ATIVO', '2026-10-01 09:30-03'),
  ('10000000-0000-4000-8000-000000000103', 'Ana Rendeira de Pesqueira', 'artesao.renda@origem.demo',   '22233344455', '87993003003', '$2b$12$wQr/O2yWO258FShoNM7QIOEnPfci7mNg9ospk3rnrlNcsmErRhyM2', 'ATIVO', '2026-10-02 10:00-03'),
  ('10000000-0000-4000-8000-000000000201', 'Maria Clara Souza',        'comprador@origem.demo',        '99988877766', '81988001001', '$2b$12$wQr/O2yWO258FShoNM7QIOEnPfci7mNg9ospk3rnrlNcsmErRhyM2', 'ATIVO', '2026-10-05 14:00-03'),
  ('10000000-0000-4000-8000-000000000202', 'João Pedro Cavalcanti',    'joao.cavalcanti@origem.demo',  '33344455566', '11987002002', '$2b$12$wQr/O2yWO258FShoNM7QIOEnPfci7mNg9ospk3rnrlNcsmErRhyM2', 'ATIVO', '2026-10-06 15:00-03'),
  ('10000000-0000-4000-8000-000000000203', 'Livraria Mangue Ltda',     'compras@manguelivros.demo',    '12345678000190', '8133003003', '$2b$12$wQr/O2yWO258FShoNM7QIOEnPfci7mNg9ospk3rnrlNcsmErRhyM2', 'ATIVO', '2026-10-07 16:00-03'),
  ('10000000-0000-4000-8000-000000000301', 'Administração Origem',     'admin@origem.demo',            '44455566677', '81990009009', '$2b$12$wQr/O2yWO258FShoNM7QIOEnPfci7mNg9ospk3rnrlNcsmErRhyM2', 'ATIVO', '2026-09-30 08:00-03'),
  ('10000000-0000-4000-8000-000000000401', 'Beatriz Curadora Ramos',   'curadoria.beatriz@origem.demo','66677788899', '81994004004', '$2b$12$wQr/O2yWO258FShoNM7QIOEnPfci7mNg9ospk3rnrlNcsmErRhyM2', 'ATIVO', '2026-10-03 11:00-03'),
  ('10000000-0000-4000-8000-000000000402', 'Carlos Curador Menezes',   'curadoria.carlos@origem.demo', '77788899900', '81995005005', '$2b$12$wQr/O2yWO258FShoNM7QIOEnPfci7mNg9ospk3rnrlNcsmErRhyM2', 'SUSPENSO', '2026-10-03 11:30-03');

-- -----------------------------------------------------------------------------
-- usuarios_papeis (10): um usuário pode acumular papéis (artesão também compra)
-- -----------------------------------------------------------------------------
INSERT INTO usuarios_papeis (usuario_id, papel) VALUES
  ('10000000-0000-4000-8000-000000000101', 'ARTESAO'),
  ('10000000-0000-4000-8000-000000000101', 'COMPRADOR'),
  ('10000000-0000-4000-8000-000000000102', 'ARTESAO'),
  ('10000000-0000-4000-8000-000000000103', 'ARTESAO'),
  ('10000000-0000-4000-8000-000000000201', 'COMPRADOR'),
  ('10000000-0000-4000-8000-000000000202', 'COMPRADOR'),
  ('10000000-0000-4000-8000-000000000203', 'COMPRADOR'),
  ('10000000-0000-4000-8000-000000000301', 'ADMIN'),
  ('10000000-0000-4000-8000-000000000401', 'CURADOR'),
  ('10000000-0000-4000-8000-000000000402', 'CURADOR');

-- -----------------------------------------------------------------------------
-- auth_login_attempts (3)
-- -----------------------------------------------------------------------------
INSERT INTO auth_login_attempts (id, email, failed_attempts, locked_until, updated_at) VALUES
  ('91000000-0000-4000-8000-000000000001', 'comprador@origem.demo',     1, NULL,                   '2026-11-20 08:00-03'),
  ('91000000-0000-4000-8000-000000000002', 'joao.cavalcanti@origem.demo', 5, '2026-11-20 09:15-03', '2026-11-20 09:00-03'),
  ('91000000-0000-4000-8000-000000000003', 'nao.cadastrado@exemplo.demo', 3, NULL,                  '2026-11-21 22:10-03');

-- -----------------------------------------------------------------------------
-- recuperacoes_senha (3): só o SHA-256 do token é guardado
-- -----------------------------------------------------------------------------
INSERT INTO recuperacoes_senha (id, usuario_id, token_hash, expira_em, usado_em, criado_em) VALUES
  ('90000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000201',
   encode(sha256('token-demo-1'::bytea), 'hex'), '2026-11-18 10:30-03', '2026-11-18 10:12-03', '2026-11-18 10:00-03'),
  ('90000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000202',
   encode(sha256('token-demo-2'::bytea), 'hex'), '2026-11-20 09:30-03', NULL,                   '2026-11-20 09:00-03'),
  ('90000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000103',
   encode(sha256('token-demo-3'::bytea), 'hex'), '2026-11-25 17:30-03', NULL,                   '2026-11-25 17:00-03');

-- -----------------------------------------------------------------------------
-- auditoria_seguranca (3): tentativas negadas
-- -----------------------------------------------------------------------------
INSERT INTO auditoria_seguranca (id, tipo_evento, decisao, motivo, operacao, usuario_id, atelie_id,
                                 correlation_id, metodo_http, caminho, ocorrido_em) VALUES
  ('92000000-0000-4000-8000-000000000001', 'FINANCIAL_ACCESS_DENIED', 'DENY', 'CURADOR_SEM_PERMISSAO',
   'ALTERAR_CHAVE_PIX', '10000000-0000-4000-8000-000000000401', '30000000-0000-4000-8000-000000000101',
   'corr-0001', 'PUT', '/api/v1/artesaos/me/chave-pix', '2026-11-08 10:00-03'),
  ('92000000-0000-4000-8000-000000000002', 'CURATOR_MANAGEMENT_DENIED', 'DENY', 'NAO_E_TITULAR',
   'GERENCIAR_CURADORES', '10000000-0000-4000-8000-000000000401', '30000000-0000-4000-8000-000000000102',
   'corr-0002', 'POST', '/api/v1/atelies/30000000-0000-4000-8000-000000000102/curadores', '2026-11-09 11:00-03'),
  ('92000000-0000-4000-8000-000000000003', 'ATELIER_AUTHORIZATION_DENIED', 'DENY', 'CURADOR_SUSPENSO',
   'GERENCIAR_CATALOGO', '10000000-0000-4000-8000-000000000402', '30000000-0000-4000-8000-000000000103',
   'corr-0003', 'PATCH', '/api/v1/pecas/40000000-0000-4000-8000-000000000301', '2026-11-10 12:00-03');

-- -----------------------------------------------------------------------------
-- artesaos (3): especialização de usuarios
-- -----------------------------------------------------------------------------
INSERT INTO artesaos (id, usuario_id, biografia_cultural, tipo_chave_pix, chave_pix_criptografada,
                      tecnica_principal, ano_inicio, foto_url, foto_alt, criado_em) VALUES
  ('20000000-0000-4000-8000-000000000101', '10000000-0000-4000-8000-000000000101',
   'Ceramista da terceira geração do Alto do Moura, em Caruaru, dedicado à modelagem figurativa em barro cozido.',
   'CPF', 'v1:aesgcm:7f3a9c...:demo-cifrado-1', 'Cerâmica Figurativa', 1998,
   'https://picsum.photos/seed/origem-severino/600/700', 'Retrato do ceramista no Alto do Moura', '2026-10-01 09:05-03'),
  ('20000000-0000-4000-8000-000000000102', '10000000-0000-4000-8000-000000000102',
   'Gravadora e cordelista de Bezerros, trabalha entalhe em imburana e máscaras de Papangu.',
   'EMAIL', 'v1:aesgcm:1b2c3d...:demo-cifrado-2', 'Xilogravura', 2004,
   'https://picsum.photos/seed/origem-quiteria/600/700', 'Retrato da gravadora em Bezerros', '2026-10-01 09:35-03'),
  ('20000000-0000-4000-8000-000000000103', '10000000-0000-4000-8000-000000000103',
   'Rendeira de renascença em Pesqueira, ensina o ofício às mulheres da comunidade há duas décadas.',
   'EVP', 'v1:aesgcm:9e8d7c...:demo-cifrado-3', 'Renda Renascença', 2006,
   NULL, NULL, '2026-10-02 10:05-03');

-- -----------------------------------------------------------------------------
-- atelies (3)
-- -----------------------------------------------------------------------------
INSERT INTO atelies (id, artesao_id, nome_comercial, polo_cultural, status, criado_em) VALUES
  ('30000000-0000-4000-8000-000000000101', '20000000-0000-4000-8000-000000000101', 'Ateliê Barro Vivo do Alto do Moura', 'Alto do Moura', 'ATIVO', '2026-10-01 09:10-03'),
  ('30000000-0000-4000-8000-000000000102', '20000000-0000-4000-8000-000000000102', 'Ateliê Xilo & Cordel de Bezerros',   'Bezerros',      'ATIVO', '2026-10-01 09:40-03'),
  ('30000000-0000-4000-8000-000000000103', '20000000-0000-4000-8000-000000000103', 'Renascença Mãos de Pesqueira',       'Pesqueira',     'ATIVO', '2026-10-02 10:10-03');

-- -----------------------------------------------------------------------------
-- atelies_curadores (3): N:M
-- -----------------------------------------------------------------------------
INSERT INTO atelies_curadores (atelie_id, usuario_id, criado_em) VALUES
  ('30000000-0000-4000-8000-000000000101', '10000000-0000-4000-8000-000000000401', '2026-10-04 10:00-03'),
  ('30000000-0000-4000-8000-000000000103', '10000000-0000-4000-8000-000000000401', '2026-10-04 10:05-03'),
  ('30000000-0000-4000-8000-000000000103', '10000000-0000-4000-8000-000000000402', '2026-10-04 10:10-03');

-- -----------------------------------------------------------------------------
-- enderecos (7): 3 de expedição (ateliês, só PE) + 4 do livro de endereços dos compradores
-- -----------------------------------------------------------------------------
INSERT INTO enderecos (id, cep, logradouro, numero, complemento, bairro, cidade, uf, is_padrao, atelie_id, usuario_id, criado_em) VALUES
  ('50000000-0000-4000-8000-000000000101', '55040120', 'Rua Mestre Vitalino',      '42',   NULL,          'Alto do Moura', 'Caruaru',   'PE', false, '30000000-0000-4000-8000-000000000101', NULL, '2026-10-01 09:12-03'),
  ('50000000-0000-4000-8000-000000000102', '55660000', 'Avenida Santo Amaro',      '185',  NULL,          'Centro',        'Bezerros',  'PE', false, '30000000-0000-4000-8000-000000000102', NULL, '2026-10-01 09:42-03'),
  ('50000000-0000-4000-8000-000000000103', '55200000', 'Rua da Renascença',        '17',   'Galpão 2',    'Centro',        'Pesqueira', 'PE', false, '30000000-0000-4000-8000-000000000103', NULL, '2026-10-02 10:12-03'),
  ('50000000-0000-4000-8000-000000000201', '50030230', 'Rua do Bom Jesus',         '125',  'Apto 302',    'Recife Antigo', 'Recife',    'PE', true,  NULL, '10000000-0000-4000-8000-000000000201', '2026-10-05 14:10-03'),
  ('50000000-0000-4000-8000-000000000204', '53020010', 'Rua do Amparo',            '60',   NULL,          'Amparo',        'Olinda',    'PE', false, NULL, '10000000-0000-4000-8000-000000000201', '2026-10-05 14:15-03'),
  ('50000000-0000-4000-8000-000000000202', '01310100', 'Avenida Paulista',         '1578', 'Conjunto 81', 'Bela Vista',    'São Paulo', 'SP', true,  NULL, '10000000-0000-4000-8000-000000000202', '2026-10-06 15:10-03'),
  ('50000000-0000-4000-8000-000000000203', '52011000', 'Rua da Aurora',            '325',  'Loja 1',      'Boa Vista',     'Recife',    'PE', true,  NULL, '10000000-0000-4000-8000-000000000203', '2026-10-07 16:10-03');

-- -----------------------------------------------------------------------------
-- pecas (6): duas por ateliê
-- -----------------------------------------------------------------------------
INSERT INTO pecas (id, atelie_id, titulo, descricao, tipologia, preco, peso_gramas, comprimento_cm, largura_cm, altura_cm,
                   is_fragil, quantidade_estoque, status, criado_em) VALUES
  ('40000000-0000-4000-8000-000000000101', '30000000-0000-4000-8000-000000000101', 'Trio de Forrozeiros em Barro',
   'Escultura em barro queimado com sanfoneiro, zabumbeiro e trianguleiro.', 'Cerâmica Figurativa', 185.00, 920, 24, 14, 18, true, 5, 'DISPONIVEL', '2026-10-02 08:00-03'),
  ('40000000-0000-4000-8000-000000000102', '30000000-0000-4000-8000-000000000101', 'Vaso Decorativo de Cerâmica Pintada',
   'Vaso modelado no torno e pintado com pigmentos terrosos.', 'Cerâmica Figurativa', 145.00, 780, 18, 18, 26, true, 7, 'DISPONIVEL', '2026-10-02 08:10-03'),
  ('40000000-0000-4000-8000-000000000201', '30000000-0000-4000-8000-000000000102', 'Máscara de Papangu em Papel Machê',
   'Máscara tradicional do carnaval de Bezerros, pintada à mão.', 'Papel Machê', 160.00, 300, 30, 22, 12, false, 3, 'DISPONIVEL', '2026-10-02 09:00-03'),
  ('40000000-0000-4000-8000-000000000202', '30000000-0000-4000-8000-000000000102', 'Xilogravura Festa no Sertão',
   'Gravura em madeira impressa em papel de algodão, tiragem numerada.', 'Xilogravura', 130.00, 150, 42, 32, 1, false, 8, 'DISPONIVEL', '2026-10-02 09:10-03'),
  ('40000000-0000-4000-8000-000000000301', '30000000-0000-4000-8000-000000000103', 'Toalha de Mesa em Renda Renascença',
   'Toalha redonda de 1,20 m bordada em renda renascença.', 'Renda', 260.00, 400, 35, 25, 4, false, 0, 'VENDIDA', '2026-10-03 08:00-03'),
  ('40000000-0000-4000-8000-000000000302', '30000000-0000-4000-8000-000000000103', 'Caminho de Mesa Renascença',
   'Caminho de mesa de 1,50 m com motivos florais.', 'Renda', 150.00, 220, 30, 20, 3, false, 4, 'DISPONIVEL', '2026-10-03 08:10-03');

-- -----------------------------------------------------------------------------
-- fotos_peca (7): entidade fraca (peca_id, ordem); uma principal por peça
-- -----------------------------------------------------------------------------
INSERT INTO fotos_peca (peca_id, ordem, url, caminho_armazenamento, is_principal) VALUES
  ('40000000-0000-4000-8000-000000000101', 0, 'https://picsum.photos/seed/origem-forrozeiros/800/800',   'atelie-101/forrozeiros-0.webp', true),
  ('40000000-0000-4000-8000-000000000101', 1, 'https://picsum.photos/seed/origem-forrozeiros-2/800/800', 'atelie-101/forrozeiros-1.webp', false),
  ('40000000-0000-4000-8000-000000000102', 0, 'https://picsum.photos/seed/origem-vaso/800/800',          'atelie-101/vaso-0.webp',        true),
  ('40000000-0000-4000-8000-000000000201', 0, 'https://picsum.photos/seed/origem-papangu/800/800',       'atelie-102/papangu-0.webp',     true),
  ('40000000-0000-4000-8000-000000000202', 0, 'https://picsum.photos/seed/origem-xilo/800/800',          'atelie-102/xilo-0.webp',        true),
  ('40000000-0000-4000-8000-000000000301', 0, 'https://picsum.photos/seed/origem-toalha/800/800',        'atelie-103/toalha-0.webp',      true),
  ('40000000-0000-4000-8000-000000000302', 0, 'https://picsum.photos/seed/origem-caminho/800/800',       'atelie-103/caminho-0.webp',     true);

-- -----------------------------------------------------------------------------
-- reservas_grupos (3) e reservas (6): uma operação de checkout por comprador
-- -----------------------------------------------------------------------------
INSERT INTO reservas_grupos (id, usuario_id, idempotency_key, payload_hash, criado_em) VALUES
  ('60000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000201', 'chk-201-0001', encode(sha256('grupo-1'::bytea), 'hex'), '2026-11-10 10:00-03'),
  ('60000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000202', 'chk-202-0001', encode(sha256('grupo-2'::bytea), 'hex'), '2026-11-11 11:00-03'),
  ('60000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000203', 'chk-203-0001', encode(sha256('grupo-3'::bytea), 'hex'), '2026-11-20 12:00-03');

INSERT INTO reservas (id, grupo_id, usuario_id, peca_id, quantidade, status, idempotency_key, criado_em, expira_em, finalizado_em) VALUES
  ('61000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000201', '40000000-0000-4000-8000-000000000101', 1, 'CONFIRMADA', 'chk-201-0001', '2026-11-10 10:00-03', '2026-11-10 10:15-03', '2026-11-10 10:04-03'),
  ('61000000-0000-4000-8000-000000000002', '60000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000201', '40000000-0000-4000-8000-000000000201', 1, 'CONFIRMADA', 'chk-201-0001', '2026-11-10 10:00-03', '2026-11-10 10:15-03', '2026-11-10 10:04-03'),
  ('61000000-0000-4000-8000-000000000003', '60000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000201', '40000000-0000-4000-8000-000000000301', 1, 'CONFIRMADA', 'chk-201-0001', '2026-11-10 10:00-03', '2026-11-10 10:15-03', '2026-11-10 10:04-03'),
  ('61000000-0000-4000-8000-000000000004', '60000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000202', '40000000-0000-4000-8000-000000000102', 1, 'CONFIRMADA', 'chk-202-0001', '2026-11-11 11:00-03', '2026-11-11 11:15-03', '2026-11-11 11:06-03'),
  ('61000000-0000-4000-8000-000000000005', '60000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000202', '40000000-0000-4000-8000-000000000202', 2, 'CONFIRMADA', 'chk-202-0001', '2026-11-11 11:00-03', '2026-11-11 11:15-03', '2026-11-11 11:06-03'),
  ('61000000-0000-4000-8000-000000000006', '60000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000203', '40000000-0000-4000-8000-000000000302', 1, 'CONFIRMADA', 'chk-203-0001', '2026-11-20 12:00-03', '2026-11-20 12:15-03', '2026-11-20 12:03-03');

-- -----------------------------------------------------------------------------
-- pedidos (3) — total = peças + frete (conferido pelo CHECK ck_pedidos_soma_exata)
--   P1: 185 + 160 + 260 = 605,00 + frete 63,00 = 668,00
--   P2: 145 + 2 x 130   = 405,00 + frete 37,00 = 442,00
--   P3: 150             = 150,00 + frete 19,00 = 169,00
-- -----------------------------------------------------------------------------
INSERT INTO pedidos (id, codigo_pedido, usuario_id, reserva_grupo_id, endereco_entrega_id,
                     endereco_entrega_snapshot, fretes_por_origem, itens_snapshot,
                     valor_total_pecas, valor_total_frete, valor_total_pedido, status, metodo_pagamento,
                     idempotency_key, payload_hash, subpedidos_gerados, subpedidos_gerados_em, pago_em, criado_em) VALUES
  ('70000000-0000-4000-8000-000000000001', 'ORG-2026-000001', '10000000-0000-4000-8000-000000000201',
   '60000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000201',
   '{"cep":"50030230","logradouro":"Rua do Bom Jesus","numero":"125","cidade":"Recife","uf":"PE"}',
   '[{"atelieId":"30000000-0000-4000-8000-000000000101","valor":25.00},{"atelieId":"30000000-0000-4000-8000-000000000102","valor":20.00},{"atelieId":"30000000-0000-4000-8000-000000000103","valor":18.00}]',
   '[{"pecaId":"40000000-0000-4000-8000-000000000101","qtd":1,"preco":185.00},{"pecaId":"40000000-0000-4000-8000-000000000201","qtd":1,"preco":160.00},{"pecaId":"40000000-0000-4000-8000-000000000301","qtd":1,"preco":260.00}]',
   605.00, 63.00, 668.00, 'APROVADO', 'PIX', 'ped-201-0001', encode(sha256('pedido-1'::bytea), 'hex'),
   true, '2026-11-10 10:09-03', '2026-11-10 10:08-03', '2026-11-10 10:05-03'),
  ('70000000-0000-4000-8000-000000000002', 'ORG-2026-000002', '10000000-0000-4000-8000-000000000202',
   '60000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000202',
   '{"cep":"01310100","logradouro":"Avenida Paulista","numero":"1578","cidade":"São Paulo","uf":"SP"}',
   '[{"atelieId":"30000000-0000-4000-8000-000000000101","valor":22.00},{"atelieId":"30000000-0000-4000-8000-000000000102","valor":15.00}]',
   '[{"pecaId":"40000000-0000-4000-8000-000000000102","qtd":1,"preco":145.00},{"pecaId":"40000000-0000-4000-8000-000000000202","qtd":2,"preco":130.00}]',
   405.00, 37.00, 442.00, 'APROVADO', 'CARTAO_CREDITO', 'ped-202-0001', encode(sha256('pedido-2'::bytea), 'hex'),
   true, '2026-11-11 11:09-03', '2026-11-11 11:08-03', '2026-11-11 11:07-03'),
  ('70000000-0000-4000-8000-000000000003', 'ORG-2026-000003', '10000000-0000-4000-8000-000000000203',
   '60000000-0000-4000-8000-000000000003', '50000000-0000-4000-8000-000000000203',
   '{"cep":"52011000","logradouro":"Rua da Aurora","numero":"325","cidade":"Recife","uf":"PE"}',
   '[{"atelieId":"30000000-0000-4000-8000-000000000103","valor":19.00}]',
   '[{"pecaId":"40000000-0000-4000-8000-000000000302","qtd":1,"preco":150.00}]',
   150.00, 19.00, 169.00, 'APROVADO', 'PIX', 'ped-203-0001', encode(sha256('pedido-3'::bytea), 'hex'),
   true, '2026-11-20 12:07-03', '2026-11-20 12:06-03', '2026-11-20 12:04-03');

-- -----------------------------------------------------------------------------
-- pagamentos (3) — ambiente sandbox; do cartão só bandeira e 4 últimos dígitos
-- -----------------------------------------------------------------------------
INSERT INTO pagamentos (id, pedido_id, gateway, ambiente, metodo, status, valor, idempotency_key, external_payment_id,
                        gateway_status_raw, pix_copia_e_cola, cartao_bandeira, cartao_ultimos_digitos, parcelas,
                        criado_em, aprovado_em) VALUES
  ('71000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000001', 'mercadopago', 'sandbox', 'PIX', 'APROVADO',
   668.00, 'pag-ped-0001', 'mp-100000001', 'approved', '00020126580014br.gov.bcb.pix0136demo-pix-1', NULL, NULL, 1,
   '2026-11-10 10:05-03', '2026-11-10 10:08-03'),
  ('71000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000002', 'mercadopago', 'sandbox', 'CARTAO_CREDITO', 'APROVADO',
   442.00, 'pag-ped-0002', 'mp-100000002', 'approved', NULL, 'visa', '4242', 3,
   '2026-11-11 11:07-03', '2026-11-11 11:08-03'),
  ('71000000-0000-4000-8000-000000000003', '70000000-0000-4000-8000-000000000003', 'mercadopago', 'sandbox', 'PIX', 'APROVADO',
   169.00, 'pag-ped-0003', 'mp-100000003', 'approved', '00020126580014br.gov.bcb.pix0136demo-pix-3', NULL, NULL, 1,
   '2026-11-20 12:04-03', '2026-11-20 12:06-03');

-- -----------------------------------------------------------------------------
-- webhooks_pagamento (3)
-- -----------------------------------------------------------------------------
INSERT INTO webhooks_pagamento (id, gateway, evento_externo_id, tipo_evento, external_payment_id, pagamento_id,
                                assinatura_valida, status_processamento, payload_hash, resumo_auditoria, recebido_em, processado_em) VALUES
  ('72000000-0000-4000-8000-000000000001', 'mercadopago', 'evt-500001', 'payment.updated', 'mp-100000001', '71000000-0000-4000-8000-000000000001',
   true, 'PROCESSADO', encode(sha256('webhook-1'::bytea), 'hex'), '{"status":"approved"}', '2026-11-10 10:08-03', '2026-11-10 10:08:02-03'),
  ('72000000-0000-4000-8000-000000000002', 'mercadopago', 'evt-500002', 'payment.updated', 'mp-100000002', '71000000-0000-4000-8000-000000000002',
   true, 'PROCESSADO', encode(sha256('webhook-2'::bytea), 'hex'), '{"status":"approved"}', '2026-11-11 11:08-03', '2026-11-11 11:08:01-03'),
  ('72000000-0000-4000-8000-000000000003', 'mercadopago', 'evt-500003', 'payment.updated', 'mp-100000003', '71000000-0000-4000-8000-000000000003',
   true, 'PROCESSADO', encode(sha256('webhook-3'::bytea), 'hex'), '{"status":"approved"}', '2026-11-20 12:06-03', '2026-11-20 12:06:03-03');

-- -----------------------------------------------------------------------------
-- outbox_eventos_notificacao (3)
-- -----------------------------------------------------------------------------
INSERT INTO outbox_eventos_notificacao (id, tipo_evento, aggregate_id, idempotency_key, payload, status,
                                        tentativas_publicacao, criado_em, publicado_em) VALUES
  ('73000000-0000-4000-8000-000000000001', 'PagamentoAprovado', '70000000-0000-4000-8000-000000000001', 'outbox-pagamento-aprovado-0001',
   '{"pedidoId":"70000000-0000-4000-8000-000000000001","valor":668.00}', 'PUBLICADO', 1, '2026-11-10 10:08-03', '2026-11-10 10:08:05-03'),
  ('73000000-0000-4000-8000-000000000002', 'PagamentoAprovado', '70000000-0000-4000-8000-000000000002', 'outbox-pagamento-aprovado-0002',
   '{"pedidoId":"70000000-0000-4000-8000-000000000002","valor":442.00}', 'PUBLICADO', 1, '2026-11-11 11:08-03', '2026-11-11 11:08:04-03'),
  ('73000000-0000-4000-8000-000000000003', 'PagamentoAprovado', '70000000-0000-4000-8000-000000000003', 'outbox-pagamento-aprovado-0003',
   '{"pedidoId":"70000000-0000-4000-8000-000000000003","valor":169.00}', 'PENDENTE', 0, '2026-11-20 12:06-03', NULL);

-- -----------------------------------------------------------------------------
-- subpedidos (6): um por ateliê de origem dentro de cada pedido
--   S1 P1/ateliê 101  entregue, repasse liquidado (peça frágil, guia aceito)
--   S2 P1/ateliê 102  em disputa por avaria (repasse congelado)
--   S3 P1/ateliê 103  entregue, disputa rejeitada, repasse retido D+7
--   S4 P2/ateliê 101  entregue, sinistro coberto pelo seguro (peça frágil)
--   S5 P2/ateliê 102  devolução por arrependimento solicitada (CDC art. 49)
--   S6 P3/ateliê 103  em trânsito
-- -----------------------------------------------------------------------------
INSERT INTO subpedidos (id, pedido_id, atelie_id, valor_pecas_subpedido, valor_frete_subpedido, valor_total_subpedido,
                        contem_peca_fragil, guia_fragil_aceito, guia_fragil_aceito_em, guia_fragil_aceito_por_usuario_id,
                        etiqueta_codigo, etiqueta_valor_seguro, etiqueta_emitida_em,
                        status_logistico, status_repasse, codigo_rastreio, data_limite_postagem, data_postagem, data_entrega,
                        devolucao_status, devolucao_solicitada_em, codigo_postagem_reversa, prazo_postagem_reversa_em,
                        devolucao_repasse_congelado, criado_em) VALUES
  ('80000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000101',
   185.00, 25.00, 210.00, true, true, '2026-11-11 09:00-03', '10000000-0000-4000-8000-000000000101',
   'ETQ-0001', 185.00, '2026-11-11 09:05-03',
   'ENTREGUE', 'LIQUIDADO_PIX', 'BR100000001PE', '2026-11-13 10:09-03', '2026-11-12 14:00-03', '2026-11-15 16:00-03',
   NULL, NULL, NULL, NULL, false, '2026-11-10 10:09-03'),
  ('80000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000102',
   160.00, 20.00, 180.00, false, false, NULL, NULL,
   'ETQ-0002', 160.00, '2026-11-11 10:00-03',
   'EM_DISPUTA', 'CONGELADO_POR_DISPUTA', 'BR100000002PE', '2026-11-13 10:09-03', '2026-11-12 15:00-03', '2026-11-15 17:00-03',
   NULL, NULL, NULL, NULL, false, '2026-11-10 10:09-03'),
  ('80000000-0000-4000-8000-000000000003', '70000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000103',
   260.00, 18.00, 278.00, false, false, NULL, NULL,
   'ETQ-0003', 260.00, '2026-11-11 11:00-03',
   'ENTREGUE', 'RETIDO_EM_CUSTODIA', 'BR100000003PE', '2026-11-13 10:09-03', '2026-11-13 09:00-03', '2026-11-16 11:00-03',
   NULL, NULL, NULL, NULL, false, '2026-11-10 10:09-03'),
  ('80000000-0000-4000-8000-000000000004', '70000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000101',
   145.00, 22.00, 167.00, true, true, '2026-11-12 08:30-03', '10000000-0000-4000-8000-000000000101',
   'ETQ-0004', 145.00, '2026-11-12 08:40-03',
   'ENTREGUE', 'LIBERADO_POS_SEGURO', 'BR100000004PE', '2026-11-14 11:09-03', '2026-11-12 13:00-03', '2026-11-18 10:00-03',
   NULL, NULL, NULL, NULL, false, '2026-11-11 11:09-03'),
  ('80000000-0000-4000-8000-000000000005', '70000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000102',
   260.00, 15.00, 275.00, false, false, NULL, NULL,
   'ETQ-0005', 260.00, '2026-11-12 09:00-03',
   'DEVOLUCAO_SOLICITADA', 'RETIDO_EM_CUSTODIA', 'BR100000005PE', '2026-11-14 11:09-03', '2026-11-12 16:00-03', '2026-11-18 15:00-03',
   'SOLICITADA_AGUARDANDO_POSTAGEM', '2026-11-20 09:00-03', 'REV-0005', '2026-11-27 23:59-03', true, '2026-11-11 11:09-03'),
  ('80000000-0000-4000-8000-000000000006', '70000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000103',
   150.00, 19.00, 169.00, false, false, NULL, NULL,
   'ETQ-0006', 150.00, '2026-11-21 09:00-03',
   'EM_TRANSITO', 'RETIDO_EM_CUSTODIA', 'BR100000006PE', '2026-11-23 12:07-03', '2026-11-21 15:00-03', NULL,
   NULL, NULL, NULL, NULL, false, '2026-11-20 12:07-03');

-- -----------------------------------------------------------------------------
-- itens_subpedido (6): snapshot de título, preço e comissão (12% da linha)
-- -----------------------------------------------------------------------------
INSERT INTO itens_subpedido (subpedido_id, peca_id, titulo_historico, quantidade, is_fragil_historico,
                             preco_unitario_historico, comissao_plataforma_historica) VALUES
  ('80000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000101', 'Trio de Forrozeiros em Barro',        1, true,  185.00, 22.20),
  ('80000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000201', 'Máscara de Papangu em Papel Machê',   1, false, 160.00, 19.20),
  ('80000000-0000-4000-8000-000000000003', '40000000-0000-4000-8000-000000000301', 'Toalha de Mesa em Renda Renascença',  1, false, 260.00, 31.20),
  ('80000000-0000-4000-8000-000000000004', '40000000-0000-4000-8000-000000000102', 'Vaso Decorativo de Cerâmica Pintada', 1, true,  145.00, 17.40),
  ('80000000-0000-4000-8000-000000000005', '40000000-0000-4000-8000-000000000202', 'Xilogravura Festa no Sertão',         2, false, 130.00, 31.20),
  ('80000000-0000-4000-8000-000000000006', '40000000-0000-4000-8000-000000000302', 'Caminho de Mesa Renascença',          1, false, 150.00, 18.00);

-- -----------------------------------------------------------------------------
-- repasses_pix (4): líquido = bruto - comissão (CHECK ck_repasses_pix_valor_liquido)
-- -----------------------------------------------------------------------------
INSERT INTO repasses_pix (id, subpedido_id, atelie_id, artesao_id, valor_bruto_pecas, taxa_comissao_percentual,
                          valor_comissao_plataforma, valor_liquido_artesao, tipo_chave_pix_snapshot, chave_pix_criptografada_snapshot,
                          status, data_entrega_confirmada, data_previsao_liberacao, idempotency_key, codigo_end_to_end_bacen,
                          liquidado_em, motivo_congelamento, congelado_em, criado_em) VALUES
  ('81000000-0000-4000-8000-000000000001', '80000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000101', '20000000-0000-4000-8000-000000000101',
   185.00, 12.00, 22.20, 162.80, 'CPF', 'v1:aesgcm:7f3a9c...:demo-cifrado-1',
   'LIQUIDADO_PIX', '2026-11-15 16:00-03', '2026-11-22 16:00-03', 'repasse-sub-0001', 'E00000000202611221600DEMO0001',
   '2026-11-22 16:05-03', NULL, NULL, '2026-11-15 16:01-03'),
  ('81000000-0000-4000-8000-000000000002', '80000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000102', '20000000-0000-4000-8000-000000000102',
   160.00, 12.00, 19.20, 140.80, 'EMAIL', 'v1:aesgcm:1b2c3d...:demo-cifrado-2',
   'CONGELADO_POR_DISPUTA', '2026-11-15 17:00-03', '2026-11-22 17:00-03', 'repasse-sub-0002', NULL,
   NULL, 'Disputa de avaria aberta pelo comprador', '2026-11-16 09:00-03', '2026-11-15 17:01-03'),
  ('81000000-0000-4000-8000-000000000003', '80000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000103', '20000000-0000-4000-8000-000000000103',
   260.00, 12.00, 31.20, 228.80, 'EVP', 'v1:aesgcm:9e8d7c...:demo-cifrado-3',
   'RETIDO_EM_CUSTODIA', '2026-11-16 11:00-03', '2026-11-23 11:00-03', 'repasse-sub-0003', NULL,
   NULL, NULL, NULL, '2026-11-16 11:01-03'),
  ('81000000-0000-4000-8000-000000000004', '80000000-0000-4000-8000-000000000005', '30000000-0000-4000-8000-000000000102', '20000000-0000-4000-8000-000000000102',
   260.00, 12.00, 31.20, 228.80, 'EMAIL', 'v1:aesgcm:1b2c3d...:demo-cifrado-2',
   'CONGELADO_POR_ARREPENDIMENTO', '2026-11-18 15:00-03', '2026-11-25 15:00-03', 'repasse-sub-0005', NULL,
   NULL, 'Devolução por arrependimento solicitada (CDC art. 49)', '2026-11-20 09:00-03', '2026-11-18 15:01-03');

-- -----------------------------------------------------------------------------
-- disputas (3)
-- -----------------------------------------------------------------------------
INSERT INTO disputas (id, subpedido_id, comprador_id, motivo, descricao, fotos_evidencia, status, aberta_em,
                      laudo_administrativo, embalagem_adequada, dano_transportadora, arbitrada_por_usuario_id, arbitrada_em,
                      valor_reembolso_comprador, status_reembolso_gateway, referencia_estorno_gateway, coberto_por_seguro_carga) VALUES
  ('82000000-0000-4000-8000-000000000001', '80000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000201',
   'Peça amassada na entrega', 'A máscara chegou com a lateral amassada e a pintura descascada.',
   '["disputas/0001/foto-1.webp","disputas/0001/foto-2.webp"]', 'EM_ANALISE', '2026-11-16 08:30-03',
   NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, false),
  ('82000000-0000-4000-8000-000000000002', '80000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000201',
   'Fio solto na renda', 'Um fio da borda veio solto.',
   '["disputas/0002/foto-1.webp"]', 'RESOLVIDA_REJEITADA', '2026-11-17 10:00-03',
   'Fio solto é característica do acabamento manual; sem dano de transporte.', true, false,
   '10000000-0000-4000-8000-000000000301', '2026-11-19 14:00-03', NULL, NULL, NULL, false),
  ('82000000-0000-4000-8000-000000000003', '80000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000202',
   'Vaso quebrado', 'O vaso chegou partido em três pedaços, caixa com marca de impacto.',
   '["disputas/0003/foto-1.webp","disputas/0003/foto-2.webp","disputas/0003/foto-3.webp"]', 'RESOLVIDA_SEGURO_FAVORAVEL', '2026-11-19 09:00-03',
   'Embalagem conforme o guia de frágeis; dano causado pela transportadora. Acionado seguro de carga.', true, true,
   '10000000-0000-4000-8000-000000000301', '2026-11-21 10:00-03', 145.00, 'refunded', 'mp-refund-900001', true);

-- -----------------------------------------------------------------------------
-- logs_notificacoes (3): destinatário sempre mascarado
-- -----------------------------------------------------------------------------
INSERT INTO logs_notificacoes (id, evento_origem, pedido_id, subpedido_id, usuario_id, atelie_id, destinatario, canal, template,
                               status, tentativas, max_tentativas, provedor, provedor_mensagem_id, erro_codigo, erro_sanitizado,
                               idempotency_key, criado_em, ultima_tentativa_em, proxima_tentativa_em, enviado_em) VALUES
  ('93000000-0000-4000-8000-000000000001', 'PagamentoAprovado', '70000000-0000-4000-8000-000000000001', NULL,
   '10000000-0000-4000-8000-000000000201', NULL, 'c*******r@origem.demo', 'EMAIL', 'pedido-aprovado',
   'ENVIADA', 1, 3, 'resend', 'msg-0001', NULL, NULL,
   'notif-pedido-aprovado-0001-email', '2026-11-10 10:08:06-03', '2026-11-10 10:08:07-03', NULL, '2026-11-10 10:08:08-03'),
  ('93000000-0000-4000-8000-000000000002', 'SubpedidoGerado', '70000000-0000-4000-8000-000000000001', '80000000-0000-4000-8000-000000000001',
   '10000000-0000-4000-8000-000000000101', '30000000-0000-4000-8000-000000000101', '+55 81 9****-1001', 'WHATSAPP', 'novo-subpedido-atelie',
   'FALHA_TRANSITORIA', 1, 3, 'twilio', NULL, 'PROVIDER_TIMEOUT', 'Tempo de resposta do provedor esgotado.',
   'notif-subpedido-0001-whatsapp', '2026-11-10 10:09:10-03', '2026-11-10 10:09:11-03', '2026-11-10 10:10:11-03', NULL),
  ('93000000-0000-4000-8000-000000000003', 'PagamentoAprovado', '70000000-0000-4000-8000-000000000003', NULL,
   '10000000-0000-4000-8000-000000000203', NULL, 'c*****s@manguelivros.demo', 'EMAIL', 'pedido-aprovado',
   'ENFILEIRADA', 0, 3, NULL, NULL, NULL, NULL,
   'notif-pedido-aprovado-0003-email', '2026-11-20 12:06:05-03', NULL, NULL, NULL);

COMMIT;

-- Conferência rápida: quantidade de registros por tabela
SELECT 'usuarios' AS tabela, count(*) FROM usuarios
UNION ALL SELECT 'usuarios_papeis', count(*) FROM usuarios_papeis
UNION ALL SELECT 'auth_login_attempts', count(*) FROM auth_login_attempts
UNION ALL SELECT 'recuperacoes_senha', count(*) FROM recuperacoes_senha
UNION ALL SELECT 'auditoria_seguranca', count(*) FROM auditoria_seguranca
UNION ALL SELECT 'artesaos', count(*) FROM artesaos
UNION ALL SELECT 'atelies', count(*) FROM atelies
UNION ALL SELECT 'atelies_curadores', count(*) FROM atelies_curadores
UNION ALL SELECT 'enderecos', count(*) FROM enderecos
UNION ALL SELECT 'pecas', count(*) FROM pecas
UNION ALL SELECT 'fotos_peca', count(*) FROM fotos_peca
UNION ALL SELECT 'reservas_grupos', count(*) FROM reservas_grupos
UNION ALL SELECT 'reservas', count(*) FROM reservas
UNION ALL SELECT 'pedidos', count(*) FROM pedidos
UNION ALL SELECT 'pagamentos', count(*) FROM pagamentos
UNION ALL SELECT 'webhooks_pagamento', count(*) FROM webhooks_pagamento
UNION ALL SELECT 'outbox_eventos_notificacao', count(*) FROM outbox_eventos_notificacao
UNION ALL SELECT 'subpedidos', count(*) FROM subpedidos
UNION ALL SELECT 'itens_subpedido', count(*) FROM itens_subpedido
UNION ALL SELECT 'repasses_pix', count(*) FROM repasses_pix
UNION ALL SELECT 'disputas', count(*) FROM disputas
UNION ALL SELECT 'logs_notificacoes', count(*) FROM logs_notificacoes;
