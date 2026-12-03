/**
 * Especificação OpenAPI 3.0.3 da API do Origem Marketplace (`/api/v1`).
 * Mantida sincronizada com as rotas reais montadas em `backend/src/routes/index.ts`.
 */
export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Origem Marketplace API',
    version: '1.0.0',
    description:
      'API REST full stack do marketplace de artesanato e economia criativa de Pernambuco (Projeto Integrador IV). Inclui autenticação JWT/Cookie HttpOnly, catálogo FTS, cache HTTP (`X-Cache`), recomendações integradas ao serviço `ia-recomendador`, reservas concorrentes, livro de endereços, checkout multi-origem, pagamentos sandbox, subpedidos e notificações assíncronas.',
  },
  servers: [
    { url: '/api/v1', description: 'Mesmo domínio (via proxy Next.js / Vercel)' },
    { url: 'http://localhost:3001/api/v1', description: 'Servidor backend local' },
  ],
  tags: [
    { name: 'Health', description: 'Saúde e disponibilidade da API' },
    { name: 'Autenticação', description: 'Cadastro, login, sessão e logout (HU-01)' },
    { name: 'Recuperação de Senha', description: 'Recuperação segura com token descartável (HU-02)' },
    { name: 'Catálogo e Busca', description: 'Busca textual PostgreSQL FTS + cache (HU-07)' },
    { name: 'Produtos e Recomendações', description: 'Vitrine pública e recomendações contextuais (HU-24)' },
    { name: 'Endereços', description: 'Livro de Endereços do Comprador (HU-11)' },
    { name: 'Reservas e Estoque', description: 'Reserva concorrente de 15 minutos (HU-06 / HU-09)' },
    { name: 'Checkout e Pedidos', description: 'Cotação multi-origem, checkout e pedidos (HU-10)' },
    { name: 'Pagamentos Sandbox', description: 'Webhooks e simulação acadêmica controlada (HU-10)' },
    { name: 'Subpedidos', description: 'Desmembramento por ateliê e trava de peça frágil (HU-12)' },
    { name: 'Notificações', description: 'Histórico auditado da mensageria assíncrona (HU-17)' },
  ],
  components: {
    securitySchemes: {
      cookieAuth: {
        type: 'apiKey',
        in: 'cookie',
        name: 'origem_session',
        description: 'Cookie HttpOnly SameSite=Lax emitido por /auth/login e /auth/register.',
      },
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Token JWT alternativo enviado no cabeçalho Authorization: Bearer <token>.',
      },
    },
    schemas: {
      ErroPadrao: {
        type: 'object',
        required: ['erro'],
        properties: {
          erro: { type: 'string', example: 'Autenticação obrigatória.' },
          codigo: { type: 'string', example: 'ENDERECO_NAO_ENCONTRADO' },
        },
      },
      UsuarioResumo: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          name: { type: 'string', example: 'Maria da Silva' },
          email: { type: 'string', format: 'email', example: 'maria@origem.pe.br' },
          role: { type: 'string', enum: ['buyer', 'artisan', 'curator', 'admin'] },
        },
      },
      ProdutoPublico: {
        type: 'object',
        properties: {
          id: { type: 'string', example: 'af7e3661-92fd-4817-a330-cdcdafbdb1d3' },
          title: { type: 'string', example: 'Casal de Retirantes em Barro' },
          artisan: { type: 'string', example: 'Mestre José do Barro' },
          hub: { type: 'string', example: 'Caruaru' },
          technique: { type: 'string', example: 'Barro/Cerâmica' },
          price: { type: 'number', example: 185.0 },
          stock: { type: 'integer', example: 5 },
          imageUrl: { type: 'string' },
        },
      },
      RecomendacaoResposta: {
        type: 'object',
        properties: {
          produtoBaseId: { type: 'string' },
          origem: {
            type: 'string',
            enum: ['servico_ia_bentoml', 'fallback_academico_backend'],
          },
          fallbackUtilizado: { type: 'boolean' },
          modelo: { type: 'string', example: 'origem-recomendador:latest' },
          aviso: { type: 'string', nullable: true },
          dados: {
            type: 'array',
            items: {
              allOf: [
                { $ref: '#/components/schemas/ProdutoPublico' },
                {
                  type: 'object',
                  properties: {
                    rank: { type: 'integer', example: 1 },
                    score: { type: 'number', example: 0.9 },
                    motivos: {
                      type: 'array',
                      items: { type: 'string' },
                      example: ['mesma_tecnica', 'mesmo_polo'],
                    },
                  },
                },
              ],
            },
          },
        },
      },
      EnderecoComprador: {
        type: 'object',
        required: ['cep', 'logradouro', 'numero', 'bairro', 'cidade', 'uf'],
        properties: {
          id: { type: 'string', format: 'uuid' },
          cep: { type: 'string', example: '50030230' },
          logradouro: { type: 'string', example: 'Rua da Aurora' },
          numero: { type: 'string', example: '100' },
          complemento: { type: 'string', example: 'Apto 202' },
          bairro: { type: 'string', example: 'Boa Vista' },
          cidade: { type: 'string', example: 'Recife' },
          uf: { type: 'string', example: 'PE' },
          principal: { type: 'boolean', example: true },
        },
      },
      CotacaoFreteResposta: {
        type: 'object',
        properties: {
          reservaGrupoId: { type: 'string', format: 'uuid' },
          cepDestino: { type: 'string', example: '50030230' },
          valorTotalPecas: { type: 'number', example: 350.0 },
          valorTotalFrete: { type: 'number', example: 38.4 },
          valorTotalPedido: { type: 'number', example: 388.4 },
          fretesPorOrigem: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                atelieId: { type: 'string', format: 'uuid' },
                atelieNome: { type: 'string', example: 'Ateliê Alto do Moura' },
                poloCultural: { type: 'string', example: 'Caruaru' },
                cepOrigem: { type: 'string', example: '55040000' },
                valorBrl: { type: 'number', example: 18.9 },
                prazoEstimadoDias: { type: 'integer', example: 3 },
              },
            },
          },
        },
      },
    },
  },
  paths: {
    '/health': {
      get: {
        tags: ['Health'],
        summary: 'Health check da API',
        responses: {
          '200': {
            description: 'Serviço operacional',
            content: {
              'application/json': {
                example: {
                  status: 'ok',
                  servico: 'origem-backend',
                  timestamp: '2026-12-03T00:00:00.000Z',
                  uptime: 120.5,
                },
              },
            },
          },
        },
      },
    },
    '/auth/register': {
      post: {
        tags: ['Autenticação'],
        summary: 'Cadastro de novo comprador',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              example: {
                name: 'Maria da Silva',
                email: 'maria@origem.pe.br',
                cpfCnpj: '52998224725',
                whatsapp: '81999998888',
                password: 'SenhaForte@2026',
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Conta criada com cookie HttpOnly origem_session',
            content: {
              'application/json': {
                schema: { type: 'object', properties: { user: { $ref: '#/components/schemas/UsuarioResumo' } } },
              },
            },
          },
          '400': { description: 'Dados inválidos', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErroPadrao' } } } },
          '409': { description: 'E-mail ou CPF/CNPJ duplicado', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErroPadrao' } } } },
        },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Autenticação'],
        summary: 'Autenticação de usuário',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              example: { email: 'maria@origem.pe.br', password: 'SenhaForte@2026' },
            },
          },
        },
        responses: {
          '200': { description: 'Autenticado com cookie HttpOnly origem_session' },
          '401': { description: 'Credenciais inválidas', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErroPadrao' } } } },
          '429': { description: 'Bloqueio temporário após 5 falhas (RNF-04)', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErroPadrao' } } } },
        },
      },
    },
    '/auth/me': {
      get: {
        tags: ['Autenticação'],
        summary: 'Dados do usuário autenticado',
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        responses: {
          '200': { description: 'Sessão ativa' },
          '401': { description: 'Não autenticado', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErroPadrao' } } } },
        },
      },
    },
    '/auth/logout': {
      post: {
        tags: ['Autenticação'],
        summary: 'Encerra a sessão removendo o cookie',
        responses: { '204': { description: 'Sessão encerrada' } },
      },
    },
    '/auth/forgot-password': {
      post: {
        tags: ['Recuperação de Senha'],
        summary: 'Solicita link de recuperação de senha (anti-enumeração)',
        requestBody: {
          required: true,
          content: { 'application/json': { example: { email: 'maria@origem.pe.br' } } },
        },
        responses: {
          '200': {
            description: 'Resposta genérica idêntica para e-mail existente ou inexistente',
            content: {
              'application/json': {
                example: {
                  mensagem: 'Se houver uma conta com este e-mail, enviaremos um link para redefinir a senha.',
                },
              },
            },
          },
          '400': { description: 'E-mail mal formatado' },
        },
      },
    },
    '/auth/reset-password': {
      post: {
        tags: ['Recuperação de Senha'],
        summary: 'Redefine a senha usando token descartável de 30 minutos',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              example: { token: 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde', password: 'NovaSenha@2026' },
            },
          },
        },
        responses: {
          '200': { description: 'Senha redefinida e sessões anteriores revogadas' },
          '400': { description: 'Token inválido, expirado, reutilizado ou senha fraca' },
        },
      },
    },
    '/auth/sandbox/recuperacao-ultimo-link': {
      get: {
        tags: ['Recuperação de Senha'],
        summary: 'Consulta o último link/token simulado (somente modo acadêmico local_sandbox fora de produção)',
        parameters: [
          { name: 'email', in: 'query', required: true, schema: { type: 'string', format: 'email' } },
        ],
        responses: {
          '200': { description: 'Link simulado encontrado ou null' },
          '404': { description: 'Indisponível em produção ou quando EMAIL_PROVIDER != local_sandbox' },
        },
      },
    },
    '/catalogo': {
      get: {
        tags: ['Catálogo e Busca'],
        summary: 'Busca textual Full-Text Search (PostgreSQL FTS + ts_rank) com cache X-Cache',
        parameters: [
          { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Termo de busca textual (ex.: barro)' },
          { name: 'polo', in: 'query', schema: { type: 'string' }, description: 'Filtro por polo cultural (ex.: Caruaru)' },
          { name: 'tipologia', in: 'query', schema: { type: 'string' }, description: 'Filtro por técnica artesanal' },
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
        ],
        responses: {
          '200': {
            description: 'Lista ranqueada com headers X-Cache (HIT/MISS) e X-Cache-Store',
            headers: {
              'X-Cache': { schema: { type: 'string', enum: ['HIT', 'MISS'] } },
              'X-Cache-Store': { schema: { type: 'string', enum: ['redis', 'memory_fallback'] } },
            },
          },
          '400': { description: 'Parâmetros inválidos' },
          '503': { description: 'Falha controlada no mecanismo FTS do banco' },
        },
      },
    },
    '/produtos': {
      get: {
        tags: ['Produtos e Recomendações'],
        summary: 'Lista produtos públicos da vitrine com cache X-Cache',
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 10 } },
          { name: 'technique', in: 'query', schema: { type: 'string' } },
          { name: 'hub', in: 'query', schema: { type: 'string' } },
        ],
        responses: {
          '200': {
            description: 'Página de produtos com header X-Cache',
            headers: { 'X-Cache': { schema: { type: 'string', enum: ['HIT', 'MISS'] } } },
          },
        },
      },
    },
    '/produtos/{id}': {
      get: {
        tags: ['Produtos e Recomendações'],
        summary: 'Detalha um produto específico com cache X-Cache',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Produto encontrado', content: { 'application/json': { schema: { $ref: '#/components/schemas/ProdutoPublico' } } } },
          '404': { description: 'Produto não encontrado' },
        },
      },
    },
    '/produtos/{id}/recomendacoes': {
      get: {
        tags: ['Produtos e Recomendações'],
        summary: 'Recomenda peças afins via serviço ia-recomendador (BentoML) ou fallback acadêmico controlado',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'limite', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 6, default: 4 } },
        ],
        responses: {
          '200': {
            description: 'Lista de recomendações com origem explícita e header X-Cache',
            headers: { 'X-Cache': { schema: { type: 'string', enum: ['HIT', 'MISS'] } } },
            content: { 'application/json': { schema: { $ref: '#/components/schemas/RecomendacaoResposta' } } },
          },
          '400': { description: 'Parâmetro limite inválido' },
          '404': { description: 'Produto base não encontrado' },
        },
      },
    },
    '/enderecos': {
      get: {
        tags: ['Endereços'],
        summary: 'Lista endereços salvos do comprador autenticado (principal primeiro)',
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        responses: { '200': { description: 'Lista de endereços' }, '401': { description: 'Não autenticado' } },
      },
      post: {
        tags: ['Endereços'],
        summary: 'Cadastra novo endereço de entrega (máximo 5 por comprador)',
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/EnderecoComprador' } } },
        },
        responses: {
          '201': { description: 'Endereço criado' },
          '401': { description: 'Não autenticado' },
          '422': { description: 'Dados inválidos ou limite de 5 endereços atingido' },
        },
      },
    },
    '/enderecos/{enderecoId}': {
      patch: {
        tags: ['Endereços'],
        summary: 'Atualiza um endereço do comprador autenticado',
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'enderecoId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { '200': { description: 'Endereço atualizado' }, '404': { description: 'Não encontrado' } },
      },
      delete: {
        tags: ['Endereços'],
        summary: 'Remove endereço preservando snapshots históricos em pedidos',
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'enderecoId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { '204': { description: 'Removido' }, '404': { description: 'Não encontrado' } },
      },
    },
    '/enderecos/{enderecoId}/principal': {
      patch: {
        tags: ['Endereços'],
        summary: 'Define o endereço informado como endereço principal do comprador',
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'enderecoId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { '200': { description: 'Endereço principal atualizado' }, '404': { description: 'Não encontrado' } },
      },
    },
    '/estoque/reservas': {
      post: {
        tags: ['Reservas e Estoque'],
        summary: 'Cria reserva concorrente de estoque por 15 minutos (lock pessimista)',
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              example: { itens: [{ pecaId: '66666666-6666-4666-8666-666666666666', quantidade: 1 }] },
            },
          },
        },
        responses: {
          '201': { description: 'Reserva ativa criada' },
          '401': { description: 'Não autenticado' },
          '409': { description: 'Estoque insuficiente' },
        },
      },
      get: {
        tags: ['Reservas e Estoque'],
        summary: 'Lista reservas do comprador autenticado',
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        responses: { '200': { description: 'Reservas do usuário' }, '401': { description: 'Não autenticado' } },
      },
    },
    '/pedidos/cotar-frete': {
      post: {
        tags: ['Checkout e Pedidos'],
        summary: 'Calcula frete multi-origem por ateliê para a reserva ativa (aceita cepDestino ou enderecoEntregaId)',
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              example: {
                reservaGrupoId: '44444444-4444-4444-8444-444444444444',
                cepDestino: '50030230',
              },
            },
          },
        },
        responses: {
          '200': { description: 'Cotação calculada', content: { 'application/json': { schema: { $ref: '#/components/schemas/CotacaoFreteResposta' } } } },
          '401': { description: 'Não autenticado' },
          '404': { description: 'Reserva ou endereço não encontrado' },
          '503': { description: 'Provedor de frete não configurado' },
        },
      },
    },
    '/pedidos/checkout': {
      post: {
        tags: ['Checkout e Pedidos'],
        summary: 'Cria pedido consolidado com idempotência e inicia cobrança Pix ou Cartão tokenizado',
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        parameters: [
          { name: 'Idempotency-Key', in: 'header', required: false, schema: { type: 'string' } },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              example: {
                reservaGrupoId: '44444444-4444-4444-8444-444444444444',
                metodoPagamento: 'PIX',
                enderecoEntrega: {
                  nomeDestinatario: 'Maria da Silva',
                  email: 'maria@origem.pe.br',
                  telefone: '81999998888',
                  cep: '50030230',
                  logradouro: 'Rua da Aurora',
                  numero: '100',
                  bairro: 'Boa Vista',
                  cidade: 'Recife',
                  uf: 'PE',
                },
              },
            },
          },
        },
        responses: {
          '201': { description: 'Pedido criado' },
          '200': { description: 'Replay idempotente' },
          '409': { description: 'Reserva expirada ou conflito de Idempotency-Key' },
          '422': { description: 'Dados inválidos ou presença proibida de PAN/CVV' },
        },
      },
    },
    '/pedidos/meus': {
      get: {
        tags: ['Checkout e Pedidos'],
        summary: 'Lista pedidos consolidados do comprador autenticado',
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        responses: { '200': { description: 'Pedidos do comprador' }, '401': { description: 'Não autenticado' } },
      },
    },
    '/pedidos/{pedidoId}': {
      get: {
        tags: ['Checkout e Pedidos'],
        summary: 'Detalha um pedido por UUID ou código OR-...',
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'pedidoId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Pedido encontrado' }, '403': { description: 'Sem permissão' }, '404': { description: 'Não encontrado' } },
      },
    },
    '/pagamentos/webhook/{gateway}': {
      post: {
        tags: ['Pagamentos Sandbox'],
        summary: 'Recebe webhook assinado do gateway (com deduplicação idempotente)',
        parameters: [
          {
            name: 'gateway',
            in: 'path',
            required: true,
            schema: { type: 'string', enum: ['pagarme_v5', 'mercado_pago', 'http_sandbox', 'local_sandbox'] },
          },
        ],
        responses: { '200': { description: 'Evento processado ou deduplicado' }, '401': { description: 'Assinatura inválida' } },
      },
    },
    '/pagamentos/sandbox/simular-webhook': {
      post: {
        tags: ['Pagamentos Sandbox'],
        summary: 'Dispara webhook local assinado no modo acadêmico PAYMENT_GATEWAY=local_sandbox',
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              example: { pedidoIdOuCodigo: 'OR-123456', evento: 'APROVADO' },
            },
          },
        },
        responses: {
          '200': { description: 'Webhook simulado processado e pedido atualizado' },
          '403': { description: 'Proibido em produção' },
        },
      },
    },
    '/atelies/{atelieId}/subpedidos': {
      get: {
        tags: ['Subpedidos'],
        summary: 'Lista subpedidos desmembrados para o ateliê (artesão/curador autorizado)',
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'atelieId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { '200': { description: 'Lista de subpedidos' }, '401': { description: 'Não autenticado' }, '403': { description: 'Sem permissão' } },
      },
    },
    '/atelies/{atelieId}/subpedidos/{subpedidoId}/emitir-etiqueta': {
      post: {
        tags: ['Subpedidos'],
        summary: 'Emite etiqueta com seguro pré-pago (exige aceite prévio do guia frágil — HTTP 428 se pendente)',
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        parameters: [
          { name: 'atelieId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          { name: 'subpedidoId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: { '200': { description: 'Etiqueta emitida' }, '428': { description: 'Aceite do guia frágil pendente (TC11)' } },
      },
    },
    '/notificacoes/minhas': {
      get: {
        tags: ['Notificações'],
        summary: 'Lista notificações transacionais auditadas do usuário autenticado (HU-17)',
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        responses: { '200': { description: 'Histórico de logs de notificações' }, '401': { description: 'Não autenticado' } },
      },
    },
  },
} as const;
