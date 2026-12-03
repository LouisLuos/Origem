'use client'

import { useCallback, useEffect, useState } from 'react'
import { Boxes, History, Layers, RotateCcw, Search, Zap } from 'lucide-react'
import { Badge, Button, Container, Input, currency } from '@/design-system'
import {
  buscarProduto,
  criarPedido,
  desfazerOperacao,
  getEstoque,
  getHistorico,
  getPedidos,
  registrarEntrada,
  registrarSaida,
  simularConcorrencia,
  type BuscaProdutoResultado,
  type EstoqueResumo,
  type HistoricoPilha,
  type ListaPedidos,
  type SearchMethod,
  type SimulacaoConcorrenteResultado,
} from '@/services/inventoryService'
import { errorMessage } from '@/utils/errors'

const card = 'min-w-0 border border-border bg-surface p-5 sm:p-6'
const prioridadeLabel: Record<number, string> = {
  1: '1 · Urgente',
  2: '2 · Expressa',
  3: '3 · Padrão',
}
const statusLabel: Record<string, string> = {
  enfileirado: 'Enfileirado',
  concluido: 'Concluído',
  rejeitado_estoque: 'Rejeitado (sem estoque)',
  cancelado: 'Cancelado (desfeito)',
}

export function InventoryOrders() {
  const [estoque, setEstoque] = useState<EstoqueResumo | null>(null)
  const [pedidos, setPedidos] = useState<ListaPedidos | null>(null)
  const [historico, setHistorico] = useState<HistoricoPilha | null>(null)
  const [ordenadoBst, setOrdenadoBst] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [mensagem, setMensagem] = useState<string | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [ocupado, setOcupado] = useState(false)

  // Busca comparativa (Hash / BST / Busca Binária)
  const [codigoBusca, setCodigoBusca] = useState('p01')
  const [metodoBusca, setMetodoBusca] = useState<SearchMethod>('hash')
  const [resultadoBusca, setResultadoBusca] = useState<BuscaProdutoResultado | null>(null)

  // Novo pedido
  const [codigoPedido, setCodigoPedido] = useState('p01')
  const [qtdPedido, setQtdPedido] = useState(1)
  const [prioridadePedido, setPrioridadePedido] = useState<1 | 2 | 3>(1)
  const [clientePedido, setClientePedido] = useState('Comprador Demo')

  // Simulação concorrente
  const [simulacao, setSimulacao] = useState<SimulacaoConcorrenteResultado | null>(null)

  const atualizarTudo = useCallback(async (usarBst = ordenadoBst) => {
    try {
      setErro(null)
      const [est, peds, hist] = await Promise.all([
        getEstoque(usarBst),
        getPedidos(),
        getHistorico(),
      ])
      setEstoque(est)
      setPedidos(peds)
      setHistorico(hist)
    } catch (reason) {
      setErro(errorMessage(reason, 'Não foi possível carregar o módulo de estoque e pedidos.'))
    } finally {
      setCarregando(false)
    }
  }, [ordenadoBst])

  useEffect(() => {
    void atualizarTudo(ordenadoBst)
  }, [atualizarTudo, ordenadoBst])

  async function executar(acao: () => Promise<void>) {
    setOcupado(true)
    setErro(null)
    setMensagem(null)
    try {
      await acao()
      await atualizarTudo(ordenadoBst)
    } catch (reason) {
      setErro(errorMessage(reason, 'Erro ao executar operação.'))
    } finally {
      setOcupado(false)
    }
  }

  return (
    <main id="main-content" className="bg-creme-50 pb-16 pt-20">
      <div className="bg-aubergine text-creme-50">
        <Container className="py-9 sm:py-12">
          <h1 className="text-3xl font-semibold text-creme-50 sm:text-5xl">
            Estoque, pedidos e concorrência (AED)
          </h1>
          <p className="mt-3 max-w-3xl text-sm text-creme-50/85">
            Demonstração interativa das estruturas de dados próprias (Lista Encadeada, Fila FIFO,
            Inserção Ordenada por prioridade, Pilha com Desfazer, Tabela Hash, Árvore Binária de
            Busca e Busca Binária) com processamento concorrente multithread no{' '}
            <code>catalog-service</code>.
          </p>
          {estoque && (
            <p className="mt-3 text-xs text-creme-50/75">
              <strong>Persistência:</strong> {estoque.persistencia} ·{' '}
              <strong>Workers ativos:</strong> {estoque.workersAtivos} threads consumidoras
            </p>
          )}
        </Container>
      </div>

      <Container className="space-y-8 pt-6">
        {erro && (
          <div role="alert" className="border border-danger/40 bg-danger/10 p-4 text-sm text-danger">
            {erro}
          </div>
        )}
        {mensagem && (
          <div role="status" className="border border-oliva/40 bg-oliva/10 p-4 text-sm text-ink">
            {mensagem}
          </div>
        )}

        {/* Resumo rápido */}
        {estoque && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className={card}>
              <p className="text-xs text-ink-soft">Peças no estoque (LinkedList)</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{estoque.totalProdutos}</p>
            </div>
            <div className={card}>
              <p className="text-xs text-ink-soft">Unidades disponíveis</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{estoque.totalUnidades}</p>
            </div>
            <div className={card}>
              <p className="text-xs text-ink-soft">Pedidos recebidos (Fila FIFO)</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{estoque.totalPedidos}</p>
            </div>
            <div className={card}>
              <p className="text-xs text-ink-soft">Histórico empilhado (Stack)</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">
                {estoque.tamanhoHistoricoPilha}
              </p>
            </div>
          </div>
        )}

        {/* Busca por Hash / BST / Busca Binária */}
        <section aria-labelledby="busca-aed-title" className={card}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <h2 id="busca-aed-title" className="flex items-center gap-2 text-xl font-semibold">
              <Search className="size-5 text-terracota" aria-hidden="true" />
              Consulta por Hash, BST ou Busca Binária
            </h2>
          </div>
          <form
            className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
            onSubmit={(event) => {
              event.preventDefault()
              void executar(async () => {
                const res = await buscarProduto(codigoBusca.trim(), metodoBusca)
                setResultadoBusca(res)
              })
            }}
          >
            <Input
              label="Código do produto"
              value={codigoBusca}
              onChange={(event) => setCodigoBusca(event.target.value)}
              placeholder="Ex.: p01"
            />
            <div>
              <label htmlFor="metodo-busca" className="mb-1.5 block text-xs font-medium text-ink">
                Estrutura / Algoritmo
              </label>
              <select
                id="metodo-busca"
                value={metodoBusca}
                onChange={(event) => setMetodoBusca(event.target.value as SearchMethod)}
                className="h-11 w-full border border-border bg-surface px-3 text-sm text-ink"
              >
                <option value="hash">Tabela Hash (HashTable · O(1) esperado)</option>
                <option value="bst">Árvore Binária de Busca (SearchTree · O(h))</option>
                <option value="binaria">Busca Binária (binary_search · O(log n))</option>
              </select>
            </div>
            <Button type="submit" disabled={ocupado}>
              Buscar
            </Button>
          </form>

          {resultadoBusca && (
            <div className="mt-4 border border-border bg-creme-50 p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong>
                  {resultadoBusca.produto.codigo} — {resultadoBusca.produto.nome}
                </strong>
                <Badge tone="oliva">
                  {resultadoBusca.metodo.toUpperCase()} · {resultadoBusca.tempoUs} µs
                </Badge>
              </div>
              <p className="mt-1 text-xs text-ink-soft">
                Saldo: <strong>{resultadoBusca.produto.quantidade}</strong> un. ·{' '}
                {currency.format(resultadoBusca.produto.preco)} · Tempo:{' '}
                <code>{resultadoBusca.complexidadeTempo}</code> · Espaço:{' '}
                <code>{resultadoBusca.complexidadeEspaco}</code>
              </p>
            </div>
          )}
        </section>

        {/* Pedidos + Simulação Concorrente */}
        <div className="grid gap-6 lg:grid-cols-2">
          <section aria-labelledby="pedidos-title" className={card}>
            <h2 id="pedidos-title" className="flex items-center gap-2 text-xl font-semibold">
              <Layers className="size-5 text-terracota" aria-hidden="true" />
              Criar pedido (FIFO + Priorização + Threads)
            </h2>
            <p className="mt-1 text-xs text-ink-soft">
              O pedido entra na fila FIFO de recebimento, é inserido em ordem de prioridade para
              saída de estoque e processado pelas threads consumidoras via <code>SyncBuffer</code>.
            </p>
            <form
              className="mt-4 space-y-3"
              onSubmit={(event) => {
                event.preventDefault()
                void executar(async () => {
                  const created = await criarPedido({
                    codigoProduto: codigoPedido.trim(),
                    quantidade: qtdPedido,
                    prioridade: prioridadePedido,
                    cliente: clientePedido,
                  })
                  setMensagem(
                    `Pedido ${created.id} (${prioridadeLabel[created.prioridade]}) finalizado com status: ${statusLabel[created.status] ?? created.status}.`,
                  )
                })
              }}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label="Código da peça"
                  value={codigoPedido}
                  onChange={(event) => setCodigoPedido(event.target.value)}
                />
                <Input
                  label="Quantidade"
                  type="number"
                  min={1}
                  value={String(qtdPedido)}
                  onChange={(event) => setQtdPedido(Math.max(1, Number(event.target.value) || 1))}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="prioridade-pedido" className="mb-1.5 block text-xs font-medium text-ink">
                    Prioridade de saída
                  </label>
                  <select
                    id="prioridade-pedido"
                    value={prioridadePedido}
                    onChange={(event) => setPrioridadePedido(Number(event.target.value) as 1 | 2 | 3)}
                    className="h-11 w-full border border-border bg-surface px-3 text-sm text-ink"
                  >
                    <option value={1}>1 · Urgente (alta)</option>
                    <option value={2}>2 · Expressa (média)</option>
                    <option value={3}>3 · Padrão (baixa)</option>
                  </select>
                </div>
                <Input
                  label="Cliente"
                  value={clientePedido}
                  onChange={(event) => setClientePedido(event.target.value)}
                />
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button type="submit" disabled={ocupado}>
                  Enviar pedido
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={ocupado}
                  onClick={() => {
                    void executar(async () => {
                      const sim = await simularConcorrencia({
                        codigoProduto: codigoPedido.trim(),
                        totalRequisicoes: 10,
                        quantidadePorPedido: 1,
                      })
                      setSimulacao(sim)
                      setMensagem(
                        `Simulação concorrente (10 threads em ${sim.codigoProduto}): ${sim.concluidos} concluídos, ${sim.rejeitados} rejeitados, estoque final = ${sim.estoqueFinal}.`,
                      )
                    })
                  }}
                >
                  <Zap className="size-4" aria-hidden="true" />
                  Simular 10 threads concorrentes
                </Button>
              </div>
            </form>

            {simulacao && (
              <div className="mt-4 border border-border bg-creme-50 p-4 text-xs space-y-1">
                <p className="font-semibold text-sm">
                  Resultado da disputa concorrente ({simulacao.codigoProduto})
                </p>
                <p>
                  Estoque inicial: <strong>{simulacao.estoqueInicial}</strong> → Estoque final:{' '}
                  <strong>{simulacao.estoqueFinal}</strong>
                </p>
                <p>
                  Confirmados: <strong>{simulacao.concluidos}</strong> · Rejeitados por saldo:{' '}
                  <strong>{simulacao.rejeitados}</strong>
                </p>
                <p>
                  Saldo negativo prevenido:{' '}
                  <strong>{simulacao.estoqueNegativoPrevenido ? 'SIM' : 'NÃO'}</strong> ·
                  Overselling prevenido:{' '}
                  <strong>{simulacao.oversellingPrevenido ? 'SIM' : 'NÃO'}</strong>
                </p>
              </div>
            )}
          </section>

          {/* Pilha de Histórico e Desfazer */}
          <section aria-labelledby="historico-title" className={card}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="historico-title" className="flex items-center gap-2 text-xl font-semibold">
                <History className="size-5 text-terracota" aria-hidden="true" />
                Histórico (Pilha LIFO) e Desfazer
              </h2>
              <Button
                type="button"
                variant="secondary"
                disabled={ocupado || !historico?.total}
                onClick={() => {
                  void executar(async () => {
                    const res = await desfazerOperacao()
                    setMensagem(
                      `Operação desfeita: "${res.operacaoDesfeita.descricao}". Saldo atual: ${res.saldoAtual ?? 'removido'}.`,
                    )
                  })
                }}
              >
                <RotateCcw className="size-4" aria-hidden="true" />
                Desfazer última
              </Button>
            </div>
            <p className="mt-1 text-xs text-ink-soft">
              Topo da pilha exibido primeiro. Desfazer reverte entradas, saídas, cadastros, remoções
              e pedidos concluídos sob lock.
            </p>
            <ol className="mt-4 max-h-72 divide-y divide-border overflow-y-auto text-sm">
              {historico?.operacoes.length ? (
                historico.operacoes.slice(0, 12).map((op) => (
                  <li key={op.id} className="py-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{op.descricao}</span>
                      <Badge tone="neutral">{op.tipo}</Badge>
                    </div>
                  </li>
                ))
              ) : (
                <li className="py-4 text-ink-soft">Nenhuma operação registrada na pilha ainda.</li>
              )}
            </ol>
          </section>
        </div>

        {/* Tabela de Estoque (LinkedList / BST) */}
        <section aria-labelledby="estoque-title" className={card}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
            <div>
              <h2 id="estoque-title" className="flex items-center gap-2 text-xl font-semibold">
                <Boxes className="size-5 text-terracota" aria-hidden="true" />
                Estoque de peças ({ordenadoBst ? 'Percurso em ordem da BST' : 'Lista Encadeada'})
              </h2>
            </div>
            <Button
              type="button"
              variant="secondary"
              disabled={ocupado}
              onClick={() => setOrdenadoBst((prev) => !prev)}
            >
              Alternar para {ordenadoBst ? 'Lista Encadeada' : 'Ordem da BST'}
            </Button>
          </div>

          {carregando ? (
            <p className="py-6 text-sm text-ink-soft">Carregando estoque…</p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs text-ink-soft">
                  <tr>
                    <th className="py-2 pr-3">Código</th>
                    <th className="py-2 pr-3">Peça</th>
                    <th className="py-2 pr-3">Polo</th>
                    <th className="py-2 pr-3 text-right">Saldo</th>
                    <th className="py-2 text-right">Ações rápidas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {estoque?.itens.map((item) => (
                    <tr key={item.codigo}>
                      <td className="py-2.5 pr-3 font-mono text-xs">{item.codigo}</td>
                      <td className="py-2.5 pr-3">
                        <span className="font-medium">{item.nome}</span>
                        <span className="block text-xs text-ink-soft">{item.artesao}</span>
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-ink-soft">{item.polo}</td>
                      <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">
                        <Badge tone={item.quantidade > 0 ? 'oliva' : 'terracota'}>
                          {item.quantidade} un.
                        </Badge>
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="inline-flex gap-2">
                          <button
                            type="button"
                            disabled={ocupado}
                            onClick={() => {
                              void executar(async () => {
                                await registrarEntrada(item.codigo, 1, 'Reposição manual')
                                setMensagem(`Entrada de +1 un. registrada em ${item.codigo}.`)
                              })
                            }}
                            className="cursor-pointer border border-border px-2.5 py-1 text-xs font-medium hover:bg-aubergine/5"
                          >
                            +1
                          </button>
                          <button
                            type="button"
                            disabled={ocupado || item.quantidade <= 0}
                            onClick={() => {
                              void executar(async () => {
                                await registrarSaida(item.codigo, 1, 'Saída manual')
                                setMensagem(`Saída de -1 un. registrada em ${item.codigo}.`)
                              })
                            }}
                            className="cursor-pointer border border-border px-2.5 py-1 text-xs font-medium hover:bg-aubergine/5 disabled:opacity-40"
                          >
                            -1
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Últimos Pedidos */}
        {pedidos && pedidos.pedidos.length > 0 && (
          <section aria-labelledby="ultimos-pedidos-title" className={card}>
            <h2 id="ultimos-pedidos-title" className="text-xl font-semibold">
              Pedidos registrados ({pedidos.pedidos.length})
            </h2>
            <p className="mt-1 text-xs text-ink-soft">
              Ordem FIFO de chegada: {pedidos.filaRecebimentoFifo.slice(-10).join(' → ')}
            </p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs text-ink-soft">
                  <tr>
                    <th className="py-2 pr-3">ID</th>
                    <th className="py-2 pr-3">Peça</th>
                    <th className="py-2 pr-3">Qtd</th>
                    <th className="py-2 pr-3">Prioridade</th>
                    <th className="py-2 pr-3">Cliente</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {pedidos.pedidos
                    .slice()
                    .reverse()
                    .slice(0, 15)
                    .map((p) => (
                      <tr key={p.id}>
                        <td className="py-2 pr-3 font-mono text-xs">{p.id}</td>
                        <td className="py-2 pr-3 font-mono text-xs">{p.codigo_produto}</td>
                        <td className="py-2 pr-3 tabular-nums">{p.quantidade}</td>
                        <td className="py-2 pr-3 text-xs">{prioridadeLabel[p.prioridade]}</td>
                        <td className="py-2 pr-3 text-xs text-ink-soft">{p.cliente}</td>
                        <td className="py-2">
                          <Badge tone={p.status === 'concluido' ? 'oliva' : 'terracota'}>
                            {statusLabel[p.status] ?? p.status}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </Container>
    </main>
  )
}
