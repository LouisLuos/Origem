from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class ProdutoPublico(BaseModel):
    id: str
    title: str
    artisan: str
    artisanId: str
    hub: str
    technique: str
    category: str | None = None
    price: float
    stock: int
    active: bool = True
    atelieId: str | None = None
    status: str | None = None
    imageUrl: str
    imageAlt: str
    description: str | None = None
    gallery: list[str] | None = None


class ArtesaoPublico(BaseModel):
    id: str
    name: str
    hub: str
    technique: str
    bio: str
    since: int | None = None
    photoUrl: str
    photoAlt: str
    coverUrl: str
    coverAlt: str
    pieces: list[ProdutoPublico] = Field(default_factory=list)


class PaginationMeta(BaseModel):
    totalItens: int
    paginaAtual: int
    totalPaginas: int
    itensPorPagina: int


class PaginatedProdutos(BaseModel):
    dados: list[ProdutoPublico]
    meta: PaginationMeta
    dataSource: str


class PaginatedArtesaos(BaseModel):
    dados: list[ArtesaoPublico]
    meta: PaginationMeta
    dataSource: str


class CestasResponse(BaseModel):
    cestas: list[list[str]]
    dataSource: str


class RecommendationItemPublico(ProdutoPublico):
    rank: int
    score: float
    similaridade: float
    coocorrencia: float
    motivos: list[str]


class RecommendationMetrics(BaseModel):
    mode: Literal["sequential", "parallel"]
    workers: int
    computeMs: float
    catalogFetchMs: float
    gatewayHttpMs: float
    totalMs: float
    catalogSize: int
    dataSource: str
    isSynthetic: bool = False


class ProductSummary(BaseModel):
    productId: str
    title: str
    technique: str
    hub: str


class RecommendationGatewayResponse(BaseModel):
    produtoNaPagina: ProductSummary
    items: list[RecommendationItemPublico]
    estrategia: str
    metrics: RecommendationMetrics


class HealthResponse(BaseModel):
    uptimeSeconds: float
    status: str
    service: str
    dataSource: str
    dbConnected: bool
    totalProducts: int
    totalArtisans: int
    recommendationServiceUrl: str


class ProdutoEstoquePublico(BaseModel):
    codigo: str
    nome: str
    artesao: str
    polo: str
    tecnica: str
    preco: float
    quantidade: int
    ativo: bool = True


class CadastroProdutoEstoqueRequest(BaseModel):
    codigo: str = Field(min_length=1, max_length=64)
    nome: str = Field(min_length=1, max_length=160)
    artesao: str = Field(min_length=1, max_length=120)
    polo: str = Field(min_length=1, max_length=100)
    tecnica: str = Field(min_length=1, max_length=100)
    preco: float = Field(ge=0)
    quantidade: int = Field(ge=0)


class MovimentacaoEstoqueRequest(BaseModel):
    quantidade: int = Field(gt=0)
    motivo: str | None = Field(default=None, max_length=180)


class EstoqueResumoResponse(BaseModel):
    persistencia: str
    totalProdutos: int
    totalUnidades: int
    totalPedidos: int
    pendentesPriorizados: int
    tamanhoHistoricoPilha: int
    workersAtivos: int
    estruturas: dict[str, str]
    itens: list[ProdutoEstoquePublico]


class BuscaProdutoResponse(BaseModel):
    metodo: Literal["hash", "bst", "binaria"]
    complexidadeTempo: str
    complexidadeEspaco: str
    tempoUs: float
    produto: ProdutoEstoquePublico


class CriarPedidoRequest(BaseModel):
    codigoProduto: str = Field(min_length=1, max_length=64)
    quantidade: int = Field(gt=0)
    prioridade: Literal[1, 2, 3] = 3
    cliente: str = Field(default="Visitante ORIGEM", max_length=120)
    aguardar: bool = True


class SimulacaoConcorrenteRequest(BaseModel):
    codigoProduto: str = Field(min_length=1, max_length=64)
    totalRequisicoes: int = Field(default=10, ge=2, le=50)
    quantidadePorPedido: int = Field(default=1, ge=1, le=20)
    prioridades: list[Literal[1, 2, 3]] | None = None


class PedidoPublico(BaseModel):
    id: str
    codigo_produto: str
    quantidade: int
    prioridade: int
    cliente: str
    status: Literal["enfileirado", "concluido", "rejeitado_estoque", "cancelado"]
    sequencia: int
    criado_em: str
    processado_em: str | None = None
    motivo: str | None = None


class ListaPedidosResponse(BaseModel):
    pedidos: list[PedidoPublico]
    filaRecebimentoFifo: list[str]
    filaPriorizadaPendente: list[PedidoPublico]
    workersAtivos: int


class SimulacaoConcorrenteResponse(BaseModel):
    codigoProduto: str
    estoqueInicial: int
    estoqueFinal: int
    totalRequisicoes: int
    quantidadePorPedido: int
    concluidos: int
    rejeitados: int
    estoqueNegativoPrevenido: bool
    oversellingPrevenido: bool
    pedidos: list[PedidoPublico]


class OperacaoHistoricoPublica(BaseModel):
    id: int
    tipo: Literal[
        "cadastro_produto",
        "remocao_produto",
        "entrada_estoque",
        "saida_estoque",
        "pedido_concluido",
    ]
    codigo_produto: str
    quantidade: int
    descricao: str
    timestamp: str
    pedido_id: str | None = None
    snapshot_anterior: dict | None = None


class HistoricoResponse(BaseModel):
    total: int
    operacoes: list[OperacaoHistoricoPublica]


class DesfazerResponse(BaseModel):
    operacaoDesfeita: OperacaoHistoricoPublica
    saldoAtual: int | None = None
    operacoesRestantes: int
