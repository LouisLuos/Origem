import { pathsComplementares, schemasComplementares, tagsComplementares } from './openapi.paths.complementares.js';

export interface OpenApiDocument {
  readonly openapi: '3.0.3';
  readonly info: {
    readonly title: string;
    readonly version: string;
    readonly description: string;
  };
  readonly servers: readonly { readonly url: string; readonly description: string }[];
  readonly tags: readonly { readonly name: string; readonly description: string }[];
  readonly components: Record<string, unknown>;
  readonly paths: Record<string, unknown>;
}

const errorResponseSchema = {
  type: 'object',
  required: ['erro'],
  properties: {
    erro: { type: 'string', example: 'Mensagem descritiva do erro.' },
    codigo: { type: 'string', example: 'CODIGO_ERRO_OPCIONAL' },
  },
};

const authSecurity = [{ cookieAuth: [] }, { bearerAuth: [] }];

/**
 * Especificação OpenAPI 3.0.3 do backend do Origem. A cobertura de rotas é verificada por
 * `tests/docs/openapi-cobertura.test.ts`.
 */
export function buildOpenApiSpec(serverBaseUrl = '/api/v1'): OpenApiDocument {
  return {
    openapi: '3.0.3',
    info: {
      title: 'Origem Marketplace API',
      version: '1.0.0',
      description:
        'API REST do marketplace Origem (artesanato e economia criativa de Pernambuco). Cobre todas as rotas do backend: autenticação, catálogo FTS, artesãos, ateliês e curadores, peças, reservas, checkout multi-origem, pedidos, subpedidos e etiquetas, devoluções (CDC), repasses Pix, disputas e notificações. Erros seguem o formato { erro, codigo? }. Integrações externas (pagamento, frete, logística reversa, Pix) dependem de configuração por ambiente; os modos sandbox são simulações acadêmicas. Guia completo: docs/api.md.',
    },
    servers: [
      { url: serverBaseUrl, description: 'API v1 (mesma origem / proxy Vercel ou local)' },
    ],
    tags: [
      { name: 'Autenticação', description: 'Cadastro, login, sessão e logout com cookie HttpOnly + JWT' },
      { name: 'Recuperação de Senha', description: 'Solicitação sem enumeração e redefinição com token descartável (HU-02)' },
      { name: 'Produtos', description: 'Consulta pública de produtos com cache (X-Cache: HIT/MISS)' },
      { name: 'Catálogo', description: 'Busca textual Full-Text Search (FTS) com filtros dinâmicos e cache (HU-07)' },
      { name: 'Recomendações', description: 'Integração com ia-recomendador e fallback acadêmico (HU-24)' },
      { name: 'Endereços', description: 'Livro de endereços de entrega do comprador (HU-11)' },
      { name: 'Reservas', description: 'Reserva concorrente de estoque por 15 minutos com lock pessimista (HU-06/HU-09)' },
      { name: 'Checkout', description: 'Cotação de frete multi-origem, pagamento idempotente e webhook (HU-10)' },
      { name: 'Pedidos', description: 'Histórico e detalhamento de pedidos do comprador autenticado' },
      { name: 'Notificações', description: 'Consulta auditada das notificações assíncronas processadas via fila/worker (HU-17)' },
      { name: 'Perfil do Artesão', description: 'Foto de perfil e capa da página pública do artesão autenticado (HU-08)' },
      ...tagsComplementares,
    ],
    components: {
      securitySchemes: {
        cookieAuth: {
          type: 'apiKey',
          in: 'cookie',
          name: 'origem_session',
          description: 'Cookie HttpOnly SameSite=Lax emitido em POST /auth/login ou POST /auth/register.',
        },
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'Token JWT HS256 alternativo via cabeçalho Authorization: Bearer <token>.',
        },
      },
      schemas: {
        ErrorResponse: errorResponseSchema,
        User: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            name: { type: 'string', example: 'Maria Compradora' },
            email: { type: 'string', format: 'email', example: 'comprador@origem.demo' },
            role: { type: 'string', enum: ['buyer', 'artisan', 'curator', 'admin'] },
          },
        },
        ProdutoPublico: {
          type: 'object',
          properties: {
            id: { type: 'string', example: '11111111-1111-4111-8111-111111111111' },
            title: { type: 'string', example: 'Boneco de Barro Vitalino' },
            artisan: { type: 'string', example: 'Mestre Severino do Barro' },
            artisanId: { type: 'string' },
            hub: { type: 'string', example: 'Alto do Moura' },
            technique: { type: 'string', example: 'Cerâmica Figurativa' },
            price: { type: 'number', example: 145.0 },
            stock: { type: 'integer', example: 6 },
            active: { type: 'boolean', example: true },
            imageUrl: { type: 'string' },
            imageAlt: { type: 'string' },
            description: { type: 'string' },
          },
        },
        RecomendacaoResponse: {
          type: 'object',
          properties: {
            produtoId: { type: 'string' },
            origem: { type: 'string', enum: ['ia', 'fallback_academico'] },
            fallback: { type: 'boolean' },
            modelo: { type: 'string', nullable: true },
            motivoFallback: { type: 'string', nullable: true },
            total: { type: 'integer' },
            dados: {
              type: 'array',
              items: {
                allOf: [
                  { $ref: '#/components/schemas/ProdutoPublico' },
                  {
                    type: 'object',
                    properties: {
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
        EnderecoPayload: {
          type: 'object',
          required: ['cep', 'logradouro', 'numero', 'bairro', 'cidade', 'uf'],
          properties: {
            cep: { type: 'string', example: '50030230' },
            logradouro: { type: 'string', example: 'Rua do Bom Jesus' },
            numero: { type: 'string', example: '120' },
            complemento: { type: 'string', example: 'Apto 201' },
            bairro: { type: 'string', example: 'Recife Antigo' },
            cidade: { type: 'string', example: 'Recife' },
            uf: { type: 'string', example: 'PE' },
            principal: { type: 'boolean', example: true },
          },
        },
        ...schemasComplementares,
      },
    },
    paths: {
      // 1. Autenticação
      '/auth/register': {
        post: {
          tags: ['Autenticação'],
          summary: 'Cadastrar novo comprador',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['name', 'email', 'cpfCnpj', 'whatsapp', 'password'],
                  properties: {
                    name: { type: 'string', example: 'Maria Silva' },
                    email: { type: 'string', format: 'email', example: 'maria@origem.demo' },
                    cpfCnpj: { type: 'string', example: '12345678909' },
                    whatsapp: { type: 'string', example: '81999990000' },
                    password: { type: 'string', example: 'Origem@2026' },
                  },
                },
              },
            },
          },
          responses: {
            '201': {
              description: 'Conta criada e cookie de sessão emitido',
              content: {
                'application/json': {
                  schema: { type: 'object', properties: { user: { $ref: '#/components/schemas/User' } } },
                },
              },
            },
            '400': { description: 'Dados inválidos', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            '409': { description: 'E-mail ou CPF/CNPJ já cadastrado', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          },
        },
      },
      '/auth/login': {
        post: {
          tags: ['Autenticação'],
          summary: 'Autenticar usuário (cookie HttpOnly + proteção contra força bruta)',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['email', 'password'],
                  properties: {
                    email: { type: 'string', format: 'email', example: 'comprador@origem.demo' },
                    password: { type: 'string', example: 'Origem@2026' },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Login realizado com sucesso',
              content: {
                'application/json': {
                  schema: { type: 'object', properties: { user: { $ref: '#/components/schemas/User' } } },
                },
              },
            },
            '401': { description: 'Credenciais inválidas' },
            '429': { description: 'Conta bloqueada temporariamente após 5 tentativas' },
          },
        },
      },
      '/auth/me': {
        get: {
          tags: ['Autenticação'],
          summary: 'Consultar sessão autenticada atual',
          security: authSecurity,
          responses: {
            '200': {
              description: 'Usuário autenticado',
              content: {
                'application/json': {
                  schema: { type: 'object', properties: { user: { $ref: '#/components/schemas/User' } } },
                },
              },
            },
            '401': { description: 'Não autenticado' },
          },
        },
      },
      '/auth/logout': {
        post: {
          tags: ['Autenticação'],
          summary: 'Encerrar sessão limpando o cookie HttpOnly',
          responses: {
            '204': { description: 'Sessão encerrada' },
          },
        },
      },

      // 2. Recuperação de Senha
      '/auth/forgot-password': {
        post: {
          tags: ['Recuperação de Senha'],
          summary: 'Solicitar link de recuperação de senha (sem enumeração de contas)',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['email'],
                  properties: {
                    email: { type: 'string', format: 'email', example: 'comprador@origem.demo' },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Resposta neutra independente da existência do e-mail',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      mensagem: {
                        type: 'string',
                        example: 'Se o e-mail estiver cadastrado, enviaremos um link para redefinir sua senha.',
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/auth/reset-password': {
        post: {
          tags: ['Recuperação de Senha'],
          summary: 'Redefinir senha com token descartável e revogar sessões antigas',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['token', 'password'],
                  properties: {
                    token: { type: 'string', example: 'token-descartavel-43-caracteres' },
                    password: { type: 'string', example: 'NovaSenha@2026' },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Senha redefinida com sucesso' },
            '400': { description: 'Token inválido, expirado ou senha fraca' },
          },
        },
      },

      // 3. Produtos
      '/produtos': {
        get: {
          tags: ['Produtos'],
          summary: 'Listar produtos públicos com cache (header X-Cache: MISS/HIT)',
          parameters: [
            { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', default: 10, maximum: 100 } },
            { name: 'technique', in: 'query', schema: { type: 'string' } },
            { name: 'hub', in: 'query', schema: { type: 'string' } },
          ],
          responses: {
            '200': {
              description: 'Lista paginada de produtos',
              headers: {
                'X-Cache': { description: 'HIT ou MISS', schema: { type: 'string', enum: ['HIT', 'MISS'] } },
                'X-Cache-Store': { description: 'redis ou memory', schema: { type: 'string', enum: ['redis', 'memory'] } },
              },
            },
          },
        },
      },
      '/produtos/{id}': {
        get: {
          tags: ['Produtos'],
          summary: 'Detalhar um produto por ID (com cache X-Cache)',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            '200': {
              description: 'Detalhes da peça',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ProdutoPublico' } } },
            },
            '404': { description: 'Produto não encontrado' },
          },
        },
      },

      // 4. Catálogo
      '/catalogo': {
        get: {
          tags: ['Catálogo'],
          summary: 'Busca textual FTS no PostgreSQL (com e sem acento) + filtros de polo/tipologia + cache',
          parameters: [
            { name: 'q', in: 'query', description: 'Termo de busca (ex.: ceramica, cerâmica, barro)', schema: { type: 'string' } },
            { name: 'polo', in: 'query', description: 'Filtro por polo cultural (aceita múltiplos valores)', schema: { type: 'string' } },
            { name: 'tipologia', in: 'query', description: 'Filtro por tipologia artesanal (aceita múltiplos valores)', schema: { type: 'string' } },
            { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', default: 20, maximum: 100 } },
          ],
          responses: {
            '200': {
              description: 'Resultados ranqueados do catálogo',
              headers: {
                'X-Cache': { description: 'HIT ou MISS', schema: { type: 'string', enum: ['HIT', 'MISS'] } },
              },
            },
            '400': { description: 'Parâmetros de consulta inválidos' },
          },
        },
      },

      // 5. Recomendações
      '/produtos/{id}/recomendacoes': {
        get: {
          tags: ['Recomendações'],
          summary: 'Obter peças recomendadas (ia-recomendador com fallback acadêmico)',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'limite', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 6, default: 4 } },
          ],
          responses: {
            '200': {
              description: 'Lista de peças recomendadas indicando origem (ia ou fallback_academico)',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/RecomendacaoResponse' } },
              },
            },
            '404': { description: 'Produto base não encontrado' },
          },
        },
      },

      // 6. Endereços
      '/enderecos': {
        get: {
          tags: ['Endereços'],
          summary: 'Listar endereços salvos do comprador autenticado',
          security: authSecurity,
          responses: { '200': { description: 'Lista de endereços' }, '401': { description: 'Não autenticado' } },
        },
        post: {
          tags: ['Endereços'],
          summary: 'Cadastrar novo endereço de entrega (até 5 por comprador)',
          security: authSecurity,
          requestBody: {
            required: true,
            content: { 'application/json': { schema: { $ref: '#/components/schemas/EnderecoPayload' } } },
          },
          responses: { '201': { description: 'Endereço criado' }, '400': { description: 'Dados inválidos' } },
        },
      },
      '/enderecos/{enderecoId}': {
        patch: {
          tags: ['Endereços'],
          summary: 'Atualizar endereço existente do comprador',
          security: authSecurity,
          parameters: [{ name: 'enderecoId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
          requestBody: {
            required: true,
            content: { 'application/json': { schema: { $ref: '#/components/schemas/EnderecoPayload' } } },
          },
          responses: { '200': { description: 'Endereço atualizado' }, '404': { description: 'Endereço não encontrado' } },
        },
        delete: {
          tags: ['Endereços'],
          summary: 'Remover endereço do comprador',
          security: authSecurity,
          parameters: [{ name: 'enderecoId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: { '204': { description: 'Endereço removido' }, '404': { description: 'Endereço não encontrado' } },
        },
      },
      '/enderecos/{enderecoId}/principal': {
        patch: {
          tags: ['Endereços'],
          summary: 'Definir endereço como principal',
          security: authSecurity,
          parameters: [{ name: 'enderecoId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: { '200': { description: 'Endereço principal atualizado' } },
        },
      },

      // 7. Reservas
      '/estoque/reservas': {
        post: {
          tags: ['Reservas'],
          summary: 'Reservar peças no estoque por 15 minutos (lock pessimista ACID + Idempotency-Key)',
          security: authSecurity,
          parameters: [
            { name: 'Idempotency-Key', in: 'header', required: false, schema: { type: 'string' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['lines'],
                  properties: {
                    lines: {
                      type: 'array',
                      items: {
                        type: 'object',
                        required: ['productId', 'quantity'],
                        properties: {
                          productId: { type: 'string', format: 'uuid' },
                          quantity: { type: 'integer', minimum: 1 },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          responses: {
            '201': { description: 'Reserva criada com TTL de 15 minutos' },
            '409': { description: 'Estoque insuficiente ou conflito concorrente' },
          },
        },
      },
      '/estoque/reservas/minhas': {
        get: {
          tags: ['Reservas'],
          summary: 'Listar reservas do comprador autenticado com relógio do servidor',
          security: authSecurity,
          responses: { '200': { description: 'Lista de reservas ativas e recentes' } },
        },
      },
      '/estoque/reservas/{grupoId}/cancelar': {
        post: {
          tags: ['Reservas'],
          summary: 'Cancelar reserva ativa e devolver unidades ao estoque',
          security: authSecurity,
          parameters: [{ name: 'grupoId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: { '200': { description: 'Reserva cancelada e estoque restaurado' } },
        },
      },
      '/estoque/reservas/{grupoId}/confirmar': {
        post: {
          tags: ['Reservas'],
          summary: 'Confirmar grupo de reservas',
          security: authSecurity,
          parameters: [{ name: 'grupoId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: { '200': { description: 'Reserva confirmada' } },
        },
      },

      // 8. Checkout
      '/pedidos/cotar-frete': {
        post: {
          tags: ['Checkout'],
          summary: 'Cotar frete multi-origem por ateliê para uma reserva ativa',
          security: authSecurity,
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['reservaGrupoId', 'cepDestino'],
                  properties: {
                    reservaGrupoId: { type: 'string', format: 'uuid' },
                    cepDestino: { type: 'string', example: '50030230' },
                    enderecoEntregaId: { type: 'string', format: 'uuid' },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Fretes calculados por ateliê de origem' } },
        },
      },
      '/pedidos/checkout': {
        post: {
          tags: ['Checkout'],
          summary: 'Criar pedido consolidado multi-origem e iniciar cobrança (Pix ou Cartão)',
          security: authSecurity,
          parameters: [
            { name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['reservaGrupoId', 'metodoPagamento', 'enderecoEntrega'],
                  properties: {
                    reservaGrupoId: { type: 'string', format: 'uuid' },
                    metodoPagamento: { type: 'string', enum: ['PIX', 'CARTAO_CREDITO'] },
                    enderecoEntregaId: { type: 'string', format: 'uuid' },
                    enderecoEntrega: {
                      type: 'object',
                      properties: {
                        nomeDestinatario: { type: 'string' },
                        email: { type: 'string', format: 'email' },
                        telefone: { type: 'string' },
                        cep: { type: 'string' },
                        logradouro: { type: 'string' },
                        numero: { type: 'string' },
                        bairro: { type: 'string' },
                        cidade: { type: 'string' },
                        uf: { type: 'string' },
                      },
                    },
                  },
                },
              },
            },
          },
          responses: {
            '201': { description: 'Pedido criado e pagamento iniciado' },
            '200': { description: 'Resposta idempotente reutilizada' },
          },
        },
      },
      '/pagamentos/webhook/{gateway}': {
        post: {
          tags: ['Checkout'],
          summary: 'Receber webhook de pagamento com deduplicação, desmembramento em subpedidos e outbox',
          parameters: [
            {
              name: 'gateway',
              in: 'path',
              required: true,
              schema: { type: 'string', enum: ['pagarme_v5', 'mercado_pago', 'local_sandbox'] },
            },
          ],
          responses: {
            '200': { description: 'Webhook processado ou duplicidade ignorada de forma idempotente' },
            '401': { description: 'Assinatura do provedor inválida' },
          },
        },
      },

      // 9. Pedidos
      '/pedidos/meus': {
        get: {
          tags: ['Pedidos'],
          summary: 'Listar pedidos do comprador autenticado',
          security: authSecurity,
          responses: { '200': { description: 'Histórico de pedidos' }, '401': { description: 'Não autenticado' } },
        },
      },
      '/pedidos/{pedidoId}': {
        get: {
          tags: ['Pedidos'],
          summary: 'Consultar detalhes de um pedido por UUID ou código do pedido',
          security: authSecurity,
          parameters: [{ name: 'pedidoId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Detalhe do pedido e pagamento atual' }, '404': { description: 'Pedido não encontrado' } },
        },
      },

      // 10. Notificações
      '/notificacoes/minhas': {
        get: {
          tags: ['Notificações'],
          summary: 'Listar trilha auditada de notificações assíncronas do usuário autenticado',
          security: authSecurity,
          responses: {
            '200': { description: 'Logs de notificações com destinatário mascarado e status de entrega' },
            '401': { description: 'Não autenticado' },
          },
        },
      },

      // Perfil público do artesão (HU-08)
      '/artesaos/me/imagens': {
        get: {
          tags: ['Perfil do Artesão'],
          summary: 'Consultar foto de perfil e capa do artesão autenticado',
          security: authSecurity,
          responses: {
            '200': { description: 'Imagens atuais (null quando ausentes) e caminho da página pública' },
            '401': { description: 'Não autenticado' },
            '403': { description: 'Usuário não é artesão habilitado (ARTESAO_NAO_HABILITADO)' },
          },
        },
      },
      '/artesaos/me/imagens/{tipo}': {
        put: {
          tags: ['Perfil do Artesão'],
          summary: 'Enviar ou substituir a foto de perfil ou a capa (JPEG/PNG até 5 MB, convertida para WebP)',
          security: authSecurity,
          parameters: [{ name: 'tipo', in: 'path', required: true, schema: { type: 'string', enum: ['foto', 'capa'] } }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['tipoMime', 'conteudoBase64'],
                  properties: {
                    tipoMime: { type: 'string', enum: ['image/jpeg', 'image/png'] },
                    conteudoBase64: { type: 'string', description: 'Base64 puro, sem prefixo data:' },
                    textoAlternativo: { type: 'string', maxLength: 200, nullable: true },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Imagem gravada; imagem anterior enviada por este fluxo é removida do Storage' },
            '400': { description: 'Tipo, formato, tamanho ou texto alternativo inválidos' },
            '403': { description: 'Usuário não é artesão habilitado' },
            '409': { description: 'Imagem alterada em outra sessão durante o envio' },
            '413': { description: 'Corpo da requisição acima do limite' },
            '502': { description: 'Armazenamento de imagens indisponível; o perfil não foi alterado' },
          },
        },
        delete: {
          tags: ['Perfil do Artesão'],
          summary: 'Remover a foto de perfil ou a capa',
          security: authSecurity,
          parameters: [{ name: 'tipo', in: 'path', required: true, schema: { type: 'string', enum: ['foto', 'capa'] } }],
          responses: {
            '200': { description: 'Imagem removida (idempotente)' },
            '403': { description: 'Usuário não é artesão habilitado' },
          },
        },
      },
      ...pathsComplementares,
    },
  };
}
