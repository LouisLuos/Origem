import { apiRequest } from '@/services/api'

export type SearchMethod = 'hash' | 'bst' | 'binaria'

export interface ProdutoEstoque {
  codigo: string
  nome: string
  artesao: string
  polo: string
  tecnica: string
  preco: number
  quantidade: number
  ativo: boolean
}

export interface EstoqueResumo {
  persistencia: string
  totalProdutos: number
  totalUnidades: number
  totalPedidos: number
  pendentesPriorizados: number
  tamanhoHistoricoPilha: number
  workersAtivos: number
  estruturas: Record<string, string>
  itens: ProdutoEstoque[]
}

export interface BuscaProdutoResultado {
  metodo: SearchMethod
  complexidadeTempo: string
  complexidadeEspaco: string
  tempoUs: number
  produto: ProdutoEstoque
}

export interface PedidoComercial {
  id: string
  codigo_produto: string
  quantidade: number
  prioridade: 1 | 2 | 3
  cliente: string
  status: 'enfileirado' | 'concluido' | 'rejeitado_estoque' | 'cancelado'
  sequencia: number
  criado_em: string
  processado_em: string | null
  motivo: string | null
}

export interface ListaPedidos {
  pedidos: PedidoComercial[]
  filaRecebimentoFifo: string[]
  filaPriorizadaPendente: PedidoComercial[]
  workersAtivos: number
}

export interface SimulacaoConcorrenteResultado {
  codigoProduto: string
  estoqueInicial: number
  estoqueFinal: number
  totalRequisicoes: number
  quantidadePorPedido: number
  concluidos: number
  rejeitados: number
  estoqueNegativoPrevenido: boolean
  oversellingPrevenido: boolean
  pedidos: PedidoComercial[]
}

export interface OperacaoHistorico {
  id: number
  tipo: 'cadastro_produto' | 'remocao_produto' | 'entrada_estoque' | 'saida_estoque' | 'pedido_concluido'
  codigo_produto: string
  quantidade: number
  descricao: string
  timestamp: string
  pedido_id: string | null
}

export interface HistoricoPilha {
  total: number
  operacoes: OperacaoHistorico[]
}

export interface DesfazerResultado {
  operacaoDesfeita: OperacaoHistorico
  saldoAtual: number | null
  operacoesRestantes: number
}

export const getEstoque = (ordenado = false) =>
  apiRequest<EstoqueResumo>(`/estoque?ordenado=${ordenado ? 'true' : 'false'}`)

export const registrarEntrada = (codigo: string, quantidade: number, motivo?: string) =>
  apiRequest<ProdutoEstoque>(`/estoque/${encodeURIComponent(codigo)}/entrada`, {
    method: 'POST',
    body: JSON.stringify({ quantidade, motivo }),
  })

export const registrarSaida = (codigo: string, quantidade: number, motivo?: string) =>
  apiRequest<ProdutoEstoque>(`/estoque/${encodeURIComponent(codigo)}/saida`, {
    method: 'POST',
    body: JSON.stringify({ quantidade, motivo }),
  })

export const buscarProduto = (codigo: string, metodo: SearchMethod) =>
  apiRequest<BuscaProdutoResultado>(
    `/estoque/busca/${encodeURIComponent(codigo)}?metodo=${metodo}`,
  )

export const criarPedido = (payload: {
  codigoProduto: string
  quantidade: number
  prioridade: 1 | 2 | 3
  cliente: string
}) =>
  apiRequest<PedidoComercial>('/pedidos', {
    method: 'POST',
    body: JSON.stringify({ ...payload, aguardar: true }),
  })

export const simularConcorrencia = (payload: {
  codigoProduto: string
  totalRequisicoes: number
  quantidadePorPedido: number
}) =>
  apiRequest<SimulacaoConcorrenteResultado>('/pedidos/simulacao-concorrente', {
    method: 'POST',
    body: JSON.stringify(payload),
  })

export const getPedidos = () => apiRequest<ListaPedidos>('/pedidos')

export const getHistorico = () => apiRequest<HistoricoPilha>('/estoque/historico')

export const desfazerOperacao = () =>
  apiRequest<DesfazerResultado>('/estoque/desfazer', { method: 'POST' })

