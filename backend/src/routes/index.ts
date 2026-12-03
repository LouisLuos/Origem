import { Router } from 'express';
import { healthRoutes } from './health.routes.js';
import { produtoRoutes } from './produto.routes.js';
import { catalogoRoutes } from './catalogo.routes.js';
import { artesaoRoutes } from './artesao.routes.js';
import { atelieRoutes } from './atelie.routes.js';
import { authRoutes } from './auth.routes.js';
import { PECAS_ROUTE_PATH, pecaRoutes } from './peca.routes.js';
import { atelieCadastroRoutes } from './atelieCadastro.routes.js';
import { estoqueRoutes } from './estoque.routes.js';
import { notificacaoRoutes } from './notificacao.routes.js';
import { pagamentoRoutes } from './pagamento.routes.js';
import { pedidoRoutes } from './pedido.routes.js';
import { enderecoRoutes } from './endereco.routes.js';
import { SUBPEDIDOS_ROUTE_PATH, subpedidoRoutes } from './subpedido.routes.js';
import { devolucaoRoutes } from './devolucao.routes.js';
import { REPASSES_PIX_ROUTE_PATH, repassePixRoutes } from './repassePix.routes.js';
import { DISPUTAS_ROUTE_PATH, disputaRoutes } from './disputa.routes.js';
import { docsRoutes } from './docs.routes.js';

export const routes = Router();

// Documentação OpenAPI 3.0 / Swagger UI (/api/v1/docs e /api/v1/docs/openapi.json)
routes.use('/docs', docsRoutes);

// Autenticação e sessão de usuários.
routes.use('/auth', authRoutes);

// Endpoint de saúde / health check
routes.use('/health', healthRoutes);

// Endpoints de catálogo e produtos
routes.use('/produtos', produtoRoutes);

// Busca textual FTS com índice GIN e ts_rank no PostgreSQL (HU-07 / TC06)
routes.use('/catalogo', catalogoRoutes);

// Endpoints de mestres e artesãos
routes.use('/artesaos', artesaoRoutes);

// Endpoints transacionais de estoque e reservas temporárias (HU-06)
routes.use('/estoque', estoqueRoutes);

// Cadastro de peças no escopo do ateliê.
routes.use(PECAS_ROUTE_PATH, pecaRoutes);

// Cadastro de ateliê e endereço de expedição.
routes.use('/atelies', atelieCadastroRoutes);

// Endpoints de governança de ateliês, finanças protegidas e curadores.
routes.use('/atelies', atelieRoutes);

// Consulta auditada das próprias notificações transacionais do usuário autenticado (HU-17).
routes.use('/notificacoes', notificacaoRoutes);

// Checkout unificado, cotação multi-origem e acompanhamento de pedidos (HU-10).
routes.use('/pedidos', pedidoRoutes);

// Recebimento de webhooks financeiros com deduplicação e validação HMAC/Basic (HU-10).
routes.use('/pagamentos', pagamentoRoutes);

// Livro de endereços de entrega do comprador (HU-11).
routes.use('/enderecos', enderecoRoutes);

// Subpedidos e emissão de etiquetas com trava de peças frágeis (HU-12 / TC05 / TC11).
routes.use(SUBPEDIDOS_ROUTE_PATH, subpedidoRoutes);

// Direito de Arrependimento em 7 dias (CDC Art. 49) e logística reversa gratuita (HU-16 / TC15).
routes.use('/devolucoes', devolucaoRoutes);

// Custódia pós-entrega (D+7) e liquidação automatizada via Pix (HU-14 / TC13).
routes.use(REPASSES_PIX_ROUTE_PATH, repassePixRoutes);

// Registro de avaria em até 48h e arbitragem administrativa de sinistros (HU-15 / TC14).
routes.use(DISPUTAS_ROUTE_PATH, disputaRoutes);
