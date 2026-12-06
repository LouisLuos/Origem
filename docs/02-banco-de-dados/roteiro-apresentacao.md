# Roteiro da apresentação — AV2 (Modelo Físico)

**Projeto:** Origem, marketplace de artesanato e economia criativa de Pernambuco
**Entrega:** 07/12/2026 · vídeo de **10 a 15 minutos** · YouTube **Não Listado** ou Google Drive compartilhado com `rdat@cesar.school`
**Arquivos que acompanham o vídeo:** [`ddl.sql`](ddl.sql) e [`seed_dml.sql`](seed_dml.sql). O [`testes_falha.sql`](testes_falha.sql) é usado na demonstração.

## Visão geral

| # | Tema | Quem | Tempo-alvo | Requisito do PDF que cobre |
|---|---|---|---|---|
| 1 | O problema e quem ele afeta | Integrante 1 | 2:30 | Roteiro 1 · Critério 1 |
| 2 | Entidades, herança e relacionamentos | Integrante 2 | 2:30 | Roteiro 2 · Critério 2 |
| 3 | Tipos de dados e políticas de exclusão | Integrante 3 | 2:30 | Roteiro 2 · Critério 2 |
| 4 | Regras de negócio blindadas no banco | Integrante 4 | 2:30 | Roteiro 2 · Critério 2 |
| 5 | Demonstração: execução e erros controlados | Integrante 5 | 3:00 | Roteiro 3 · Critério 3 |
| | **Total** | | **13:00** | margem de 2 min até o limite de 15 |

Regras que valem para todos:

- Cada pessoa fala **no mínimo 1min30s** (o roteiro prevê 2min30s para dar folga) e **começa dizendo o nome completo**.
- **Não ler código.** Os tópicos abaixo são lembretes de assunto, não texto para ler. Mostrar o script na tela é permitido; ler linha por linha, não.
- Explicar sempre **o risco** que a decisão evita, e não só o que foi feito. É isso que o critério 1 e o critério 4 avaliam.
- Cada pessoa termina passando a palavra para a próxima, para o vídeo ficar contínuo.

---

## Parte 1 — O problema e quem ele afeta (Integrante 1 · 2:30)

**Abertura:** "Olá, eu sou [NOME COMPLETO] e vou apresentar o problema que o Origem resolve."

**O que falar:**

1. **Contexto (30 s).** Artesãos de polos como Caruaru (Alto do Moura), Bezerros e Pesqueira vendem peças únicas ou de tiragem pequena. Hoje dependem de intermediários e de vendas informais por WhatsApp.
2. **Quem usa (30 s).** Quatro perfis:
   - **comprador**, que monta um carrinho com peças de vários ateliês;
   - **artesão**, que publica o acervo e recebe por Pix;
   - **curador**, que ajuda a gerenciar o ateliê;
   - **administrador**, que arbitra disputas.
3. **Dores que viram risco de dado (1 min).** Escolher três e dar um exemplo concreto de cada:
   - **Vender a mesma peça duas vezes:** dois compradores pagam pela mesma peça única. Por isso existe a reserva com prazo de expiração e o controle de estoque.
   - **Um pedido, vários ateliês:** frete, etiqueta e repasse são por ateliê. Se o pedido não for desmembrado em subpedidos, ninguém sabe quanto pagar a quem.
   - **Dinheiro do artesão:** o valor fica retido até a entrega e congela se houver disputa de avaria. Sem isso, a plataforma paga e depois não consegue estornar.
   - **Dados sensíveis:** a chave Pix é guardada cifrada e nunca se guarda número de cartão.
4. **Ponte para o modelo (30 s).** "Para isso, o banco tem 22 tabelas em cinco blocos: identidade e acesso, acervo, reserva, pedido e pagamento, e pós-venda. A ideia central é que **o próprio banco recusa o dado errado**, mesmo que a aplicação tenha um bug."

**Passa para:** "Agora o [Integrante 2] mostra como essas entidades se relacionam."

---

## Parte 2 — Entidades, herança e relacionamentos (Integrante 2 · 2:30)

**Abertura:** "Eu sou [NOME COMPLETO] e vou explicar como traduzimos o modelo lógico em tabelas."

**O que falar** (de preferência com o diagrama ou a lista de tabelas na tela):

1. **Generalização / especialização (45 s).**
   - Todo ator é um `usuario`. O **artesão é uma especialização** do usuário, numa relação 1:1 garantida por um UNIQUE em `usuario_id`. Assim cada usuário tem no máximo um perfil de artesão.
   - Um usuário pode ter **vários papéis ao mesmo tempo** (um artesão também compra). Isso fica na tabela `usuarios_papeis`, com **PK composta (usuario, papel)**, que impede o mesmo papel duas vezes.
2. **Relacionamentos 1:1 e 1:N (30 s).**
   - Artesão → ateliê é **1:1** no MVP.
   - Ateliê → peças é **1:N**.
   - Pedido → subpedidos é **1:N**, com UNIQUE em (pedido, ateliê): um subpedido por ateliê de origem.
3. **N:M (45 s).**
   - **Curadores × ateliês:** um curador cuida de vários ateliês e um ateliê tem vários curadores. É a tabela associativa `atelies_curadores`, com **PK composta**.
   - **Subpedido × peças:** a tabela `itens_subpedido` também tem PK composta e guarda um **snapshot** do título, do preço e da comissão no momento da venda. Se o artesão mudar o preço amanhã, o histórico não muda.
4. **Entidade fraca (30 s).** `fotos_peca` só existe dentro de uma peça e é identificada por **(peça, ordem)**, sem id próprio. Se a peça é apagada, as fotos vão junto.
5. **Caso especial (opcional, se sobrar tempo).** O endereço pertence **a um ateliê ou a um comprador**. Um CHECK obriga a ter pelo menos um dono.

**Passa para:** "O [Integrante 3] explica a escolha dos tipos e o que acontece quando algo é apagado."

---

## Parte 3 — Tipos de dados e políticas de exclusão (Integrante 3 · 2:30)

**Abertura:** "Eu sou [NOME COMPLETO] e vou justificar os tipos de dados e as ações das chaves estrangeiras."

**O que falar:**

1. **Tipos e por quê (1 min 15 s).** Para cada tipo, dizer o risco que ele evita:
   - **`NUMERIC(10,2)` para dinheiro:** `FLOAT` gera erro de arredondamento (0,1 + 0,2 ≠ 0,3). Em repasse e comissão, um centavo errado é dinheiro de alguém.
   - **`UUID` como chave primária:** não dá para adivinhar o próximo id (segurança em URLs da API) e pode ser gerado fora do banco.
   - **`TIMESTAMPTZ`:** prazos como a reserva de 15 minutos, a postagem e o D+7 do repasse dependem de fuso horário correto.
   - **`ENUM` para status:** a lista de estados fica fechada e um status digitado errado é recusado.
   - **`VARCHAR(n)` e `CHAR(n)`:** limite de tamanho coerente com a validação da API. CEP e UF têm tamanho fixo.
   - **`JSONB`:** snapshot do endereço e dos itens no pedido, para o pedido não mudar se o comprador editar o endereço depois.
   - **Coluna gerada `tsvector`:** busca textual em português mantida pelo próprio banco.
2. **Políticas `ON DELETE` (1 min 15 s).** Usar a regra: "o que acontece com o filho se o pai sumir?"
   - **RESTRICT, onde há histórico financeiro ou de venda:** não se apaga um ateliê com peças, uma peça já vendida, um pedido com pagamento nem um usuário com pedidos. O certo é arquivar.
   - **CASCADE, onde o filho não faz sentido sozinho:** fotos da peça, papéis do usuário, vínculos de curadoria, itens do subpedido e tokens de recuperação de senha.
   - **SET NULL, onde o registro precisa sobreviver:** o pedido perde a referência ao endereço apagado, mas mantém o snapshot. O log de notificação perde o usuário, mas continua como auditoria.
   - **Sem FK de propósito:** a `auditoria_seguranca` guarda os ids como texto para registrar até tentativas com ids inexistentes e sobreviver a exclusões.

**Passa para:** "O [Integrante 4] mostra as regras de negócio que o banco garante sozinho."

---

## Parte 4 — Regras de negócio blindadas no banco (Integrante 4 · 2:30)

**Abertura:** "Eu sou [NOME COMPLETO] e vou mostrar quais regras de negócio ficaram protegidas por CHECK, UNIQUE e triggers."

**O que falar** (escolher exemplos de cada grupo, não precisa citar todos):

1. **CHECK de faixa e formato (30 s).**
   - Preço maior que zero, peso mínimo de 50 g e medidas positivas, porque o frete é calculado pela cubagem.
   - Comissão entre 0 e 50%; parcelas de 1 a 12.
   - Formato de CEP, CPF/CNPJ e telefone.
   - **O ateliê precisa expedir de Pernambuco** (UF = PE no endereço do ateliê), enquanto o comprador pode morar em qualquer estado.
2. **CHECK de coerência entre colunas (45 s).**
   - **Soma exata:** total do pedido = peças + frete. O mesmo vale para o subpedido e para o repasse (líquido = bruto − comissão).
   - **Ciclo de vida:** cada status exige as datas certas. Um pedido APROVADO tem que ter data de pagamento, uma reserva CONFIRMADA tem data de finalização, e um repasse só fica LIQUIDADO com o código do Banco Central.
   - **Trava de peça frágil:** não se emite etiqueta de peça frágil sem o aceite do guia de embalagem.
   - **Datas:** entrega depois da postagem; arbitragem depois da abertura da disputa.
3. **UNIQUE (45 s).**
   - Chaves candidatas: e-mail, CPF/CNPJ, código do pedido.
   - **Idempotência:** se o comprador clicar duas vezes em "pagar", a mesma chave impede um segundo pedido.
   - **UNIQUE parcial:** só um pagamento ativo por pedido (evita cobrança em dobro), uma foto principal por peça e um endereço principal por comprador.
4. **Triggers, onde o CHECK não alcança (30 s).** O CHECK olha só a linha nova. Para comparar o valor antigo com o novo usamos triggers:
   - os valores do subpedido e do repasse não podem ser alterados depois de gerados;
   - os itens do subpedido não aceitam UPDATE;
   - a auditoria é somente inserção (UPDATE, DELETE e TRUNCATE são bloqueados).

**Passa para:** "Agora o [Integrante 5] executa tudo e mostra o banco bloqueando dados inválidos."

---

## Parte 5 — Demonstração: execução e erros controlados (Integrante 5 · 3:00)

**Abertura:** "Eu sou [NOME COMPLETO] e vou executar os scripts do zero e provocar erros de propósito."

> ⚠️ **Use um banco separado só para a gravação.** O `ddl.sql` começa apagando tabelas com os mesmos nomes do app. **Não rode no projeto Supabase da aplicação.** Use um PostgreSQL local (`createdb origem_av2`) ou um projeto Supabase descartável.

**Passo a passo na tela (terminal com `psql`, fonte grande):**

1. **Execução limpa (45 s).**
   ```bash
   psql -d origem_av2 -v ON_ERROR_STOP=1 -f ddl.sql
   psql -d origem_av2 -v ON_ERROR_STOP=1 -f seed_dml.sql
   ```
   Fala: o DDL cria as tabelas na ordem pai → filho e termina com COMMIT sem erro. O seed termina com a tabela de contagem: todas as 22 tabelas com 3 registros ou mais.
2. **Testes de falha (1 min 45 s).** O PDF exige no mínimo 2. Mostrar **4**, colando um comando por vez do `testes_falha.sql` e lendo o **nome da constraint** na mensagem de erro:

   | Teste | O que tenta | Erro esperado |
   |---|---|---|
   | T1 | Peça de um ateliê que não existe | `fk_pecas_atelie` (FK) |
   | T7 | Pedido cujo total ≠ peças + frete | `ck_pedidos_soma_exata` (CHECK) |
   | T5 | Cadastrar e-mail repetido | `uq_usuarios_email` (UNIQUE) |
   | T10 | Apagar ateliê que tem peças | RESTRICT de `fk_pecas_atelie` |

   Para cada um, dizer em uma frase **qual problema do negócio** isso evita. Exemplo para o T7: "o comprador nunca é cobrado por um valor diferente do que viu no carrinho".
   Se sobrar tempo: **T13** (tentar apagar a auditoria e ver o trigger bloquear).
3. **Contraprova (20 s, opcional).** Rodar o bloco final do `testes_falha.sql`. O CASCADE remove os papéis e os vínculos do curador apagado, e o `ROLLBACK` desfaz tudo.
4. **Encerramento (10 s).** "Esses são os scripts do Origem. O banco garante a integridade dos dados mesmo que a aplicação falhe. Obrigado."

---

## Checklist antes de enviar

- [ ] Todos os nomes completos foram ditos no início de cada fala.
- [ ] Cada pessoa tem pelo menos 1min30s no vídeo final.
- [ ] O vídeo tem entre 10 e 15 minutos.
- [ ] Os scripts rodaram do zero na gravação, sem erro.
- [ ] Pelo menos 2 erros controlados aparecem com a mensagem do banco legível na tela.
- [ ] O vídeo está como Não Listado no YouTube, ou no Drive com acesso para `rdat@cesar.school`.
- [ ] O link do vídeo, o `ddl.sql` e o `seed_dml.sql` foram enviados até **07/12/2026**.
