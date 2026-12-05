-- =============================================================================
-- Projeto Origem — AV2 · Testes de falha proposital (para a demonstração em vídeo)
-- Rodar DEPOIS de ddl.sql e seed_dml.sql, SEM ON_ERROR_STOP, para ver todas as mensagens:
--   psql -d origem -f testes_falha.sql
-- Todos os comandos abaixo DEVEM falhar. O nome da constraint aparece na mensagem de erro.
-- =============================================================================

-- T1 · FOREIGN KEY: peça apontando para um ateliê que não existe
--      espera: violates foreign key constraint "fk_pecas_atelie"
INSERT INTO pecas (atelie_id, titulo, descricao, tipologia, preco, peso_gramas, comprimento_cm, largura_cm, altura_cm)
VALUES ('30000000-0000-4000-8000-999999999999', 'Peça órfã', 'Sem ateliê', 'Cerâmica', 50.00, 200, 10, 10, 10);

-- T2 · CHECK: preço negativo
--      espera: violates check constraint "ck_pecas_preco"
INSERT INTO pecas (atelie_id, titulo, descricao, tipologia, preco, peso_gramas, comprimento_cm, largura_cm, altura_cm)
VALUES ('30000000-0000-4000-8000-000000000101', 'Peça com preço negativo', 'Teste', 'Cerâmica', -10.00, 200, 10, 10, 10);

-- T3 · CHECK: peso abaixo do mínimo para cálculo de frete (50 g)
--      espera: violates check constraint "ck_pecas_peso_minimo"
INSERT INTO pecas (atelie_id, titulo, descricao, tipologia, preco, peso_gramas, comprimento_cm, largura_cm, altura_cm)
VALUES ('30000000-0000-4000-8000-000000000101', 'Peça leve demais', 'Teste', 'Cerâmica', 30.00, 10, 10, 10, 10);

-- T4 · CHECK: endereço de expedição de ateliê fora de Pernambuco
--      espera: violates check constraint "ck_enderecos_uf"
INSERT INTO enderecos (cep, logradouro, numero, bairro, cidade, uf, atelie_id)
VALUES ('01310100', 'Avenida Paulista', '1000', 'Bela Vista', 'São Paulo', 'SP', '30000000-0000-4000-8000-000000000102');

-- T5 · UNIQUE: e-mail já cadastrado
--      espera: duplicate key value violates unique constraint "uq_usuarios_email"
INSERT INTO usuarios (nome, email, cpf_cnpj, telefone_whatsapp, senha_hash)
VALUES ('Outra Maria', 'comprador@origem.demo', '10120230344', '81999990000', 'hash');

-- T6 · PRIMARY KEY composta: mesmo papel duas vezes para o mesmo usuário
--      espera: duplicate key value violates unique constraint "pk_usuarios_papeis"
INSERT INTO usuarios_papeis (usuario_id, papel) VALUES ('10000000-0000-4000-8000-000000000201', 'COMPRADOR');

-- T7 · CHECK: total do pedido diferente de peças + frete
--      espera: violates check constraint "ck_pedidos_soma_exata"
INSERT INTO pedidos (codigo_pedido, usuario_id, reserva_grupo_id, endereco_entrega_snapshot, fretes_por_origem, itens_snapshot,
                     valor_total_pecas, valor_total_frete, valor_total_pedido, metodo_pagamento, idempotency_key, payload_hash)
VALUES ('ORG-2026-999999', '10000000-0000-4000-8000-000000000201', '60000000-0000-4000-8000-000000000001', '{}', '[]', '[]',
        100.00, 10.00, 999.00, 'PIX', 'ped-teste-soma', encode(sha256('x'::bytea), 'hex'));

-- T8 · CHECK de datas: data de entrega anterior à postagem
--      espera: violates check constraint "ck_subpedidos_datas_entrega"
UPDATE subpedidos SET data_entrega = '2026-11-01 10:00-03'
WHERE id = '80000000-0000-4000-8000-000000000006';

-- T9 · CHECK de estado: repasse marcado como liquidado sem o comprovante do Banco Central
--      espera: violates check constraint "ck_repasses_pix_liquidado_bacen"
UPDATE repasses_pix SET status = 'LIQUIDADO_PIX'
WHERE id = '81000000-0000-4000-8000-000000000003';

-- T10 · ON DELETE RESTRICT: apagar um ateliê que tem peças publicadas
--       espera: update or delete on table "atelies" violates foreign key constraint "fk_pecas_atelie"
DELETE FROM atelies WHERE id = '30000000-0000-4000-8000-000000000101';

-- T11 · NOT NULL: usuário sem nome
--       espera: null value in column "nome" ... violates not-null constraint
INSERT INTO usuarios (nome, email, cpf_cnpj, telefone_whatsapp, senha_hash)
VALUES (NULL, 'sem.nome@origem.demo', '20230340455', '81999990001', 'hash');

-- T12 · ENUM: status fora da lista permitida
--       espera: invalid input value for enum status_peca: "PROMOCAO"
UPDATE pecas SET status = 'PROMOCAO' WHERE id = '40000000-0000-4000-8000-000000000101';

-- T13 · TRIGGER: auditoria é somente inserção
--       espera: auditoria_seguranca é somente inserção: DELETE não é permitido
DELETE FROM auditoria_seguranca WHERE id = '92000000-0000-4000-8000-000000000001';

-- T14 · TRIGGER: valor histórico do subpedido não pode ser alterado
--       espera: Valores históricos de subpedidos são imutáveis após a geração.
UPDATE subpedidos SET valor_frete_subpedido = 0.00, valor_total_subpedido = 185.00
WHERE id = '80000000-0000-4000-8000-000000000001';

-- -----------------------------------------------------------------------------
-- Contraprova (deve FUNCIONAR): ON DELETE CASCADE, dentro de uma transação desfeita no fim.
-- Ao apagar o curador suspenso, seus papéis e vínculos de curadoria somem junto.
-- -----------------------------------------------------------------------------
BEGIN;
  SELECT (SELECT count(*) FROM usuarios_papeis   WHERE usuario_id = '10000000-0000-4000-8000-000000000402') AS papeis_antes,
         (SELECT count(*) FROM atelies_curadores WHERE usuario_id = '10000000-0000-4000-8000-000000000402') AS vinculos_antes;
  DELETE FROM usuarios WHERE id = '10000000-0000-4000-8000-000000000402';
  SELECT (SELECT count(*) FROM usuarios_papeis   WHERE usuario_id = '10000000-0000-4000-8000-000000000402') AS papeis_depois,
         (SELECT count(*) FROM atelies_curadores WHERE usuario_id = '10000000-0000-4000-8000-000000000402') AS vinculos_depois;
ROLLBACK;
