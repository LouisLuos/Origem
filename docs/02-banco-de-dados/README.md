# Banco de Dados — AV2 (Modelo Físico)

Scripts PostgreSQL (13+) do Origem para a entrega da AV2.

| Arquivo | Conteúdo |
|---|---|
| [`ddl.sql`](ddl.sql) | 15 tipos ENUM, 22 tabelas, 22 PK, 32 FK, 22 UNIQUE + 5 UNIQUE parciais, 83 CHECK, 4 triggers e índices |
| [`seed_dml.sql`](seed_dml.sql) | Povoamento: no mínimo 3 registros válidos em cada uma das 22 tabelas |
| [`testes_falha.sql`](testes_falha.sql) | 14 comandos que devem ser bloqueados pelo SGBD, mais uma contraprova de `ON DELETE CASCADE` |

## Como executar

```bash
createdb origem
psql -d origem -v ON_ERROR_STOP=1 -f ddl.sql
psql -d origem -v ON_ERROR_STOP=1 -f seed_dml.sql
psql -d origem -f testes_falha.sql
```

O `ddl.sql` começa removendo os objetos existentes, então pode ser executado de novo para recomeçar do zero.
O `testes_falha.sql` roda sem `ON_ERROR_STOP` para mostrar todas as mensagens de erro em sequência.

## Origem e diferenças em relação ao banco do app

A estrutura vem do banco real da aplicação (`backend/prisma/schema.prisma` e `backend/prisma/migrations/`).
As mudanças abaixo valem só para estes scripts. As migrations do app não foram alteradas.

- Constraints nomeadas com prefixos `pk_`, `fk_`, `uq_`, `ck_` (no app, os nomes são gerados pelo Prisma).
- `VARCHAR(n)` com tamanho explícito e `TIMESTAMPTZ` no lugar de `TIMESTAMP(3)`.
- PK composta nas tabelas associativas e na entidade fraca, sem a coluna `id` artificial:
  `usuarios_papeis (usuario_id, papel)`, `atelies_curadores (atelie_id, usuario_id)`,
  `itens_subpedido (subpedido_id, peca_id)`, `fotos_peca (peca_id, ordem)`.
- Tipos ENUM em snake_case (`status_peca` em vez de `"StatusPeca"`).
- CHECKs extras marcados com `[AV2]` no script: formato de e-mail, CPF/CNPJ e telefone (as mesmas regras que a API valida) e coerência de datas (por exemplo, entrega depois da postagem).
- RLS e GRANT/REVOKE ficaram de fora porque dependem dos papéis do Supabase.

## Validação

Os três scripts foram executados em um PostgreSQL limpo (PGlite 0.6.1, PostgreSQL 19 em WebAssembly):
o DDL roda duas vezes seguidas sem erro, o seed insere todos os registros e os 14 testes de falha
são bloqueados pela constraint ou trigger indicada no comentário de cada um.
