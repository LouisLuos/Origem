/**
 * Rotas complementares da especificação OpenAPI: governança de ateliês, peças, subpedidos,
 * devoluções, repasses, disputas, artesãos, saúde e utilidades de autenticação.
 *
 * Fonte de verdade: os arquivos de `src/routes`, os validators e os services. O teste
 * `tests/docs/openapi-cobertura.test.ts` falha se uma rota do código ficar sem documentação
 * ou se a especificação documentar uma rota inexistente.
 */

const auth = [{ cookieAuth: [] }, { bearerAuth: [] }];

const erro = (description: string) => ({
  description,
  content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
});

const ok = (description: string, schema?: Record<string, unknown>) =>
  schema ? { description, content: { 'application/json': { schema } } } : { description };

const json = (schema: Record<string, unknown>, required = true) => ({
  required,
  content: { 'application/json': { schema } },
});

const pathParam = (name: string, description?: string, format?: 'uuid') => ({
  name,
  in: 'path',
  required: true,
  ...(description ? { description } : {}),
  schema: { type: 'string', ...(format ? { format } : {}) },
});

const ref = (nome: string) => ({ $ref: `#/components/schemas/${nome}` });
const lista = (nome: string) => ({ type: 'object', properties: { dados: { type: 'array', items: ref(nome) } } });

const atelieId = pathParam('atelieId', 'UUID do ateliê (até 100 caracteres)');
const subpedidoIdUuid = pathParam('subpedidoId', undefined, 'uuid');

/** Respostas comuns às rotas protegidas pelo RBAC de ateliê. */
const rbacAtelie = {
  '400': erro('atelieId vazio ou acima de 100 caracteres'),
  '401': erro('Não autenticado'),
  '403': erro('Sem vínculo com o ateliê ou papel insuficiente (ACESSO_ATELIE_NEGADO / ACESSO_FINANCEIRO_BLOQUEADO)'),
  '503': erro('Autenticação ou persistência indisponível (AUTENTICACAO_INDISPONIVEL / PERSISTENCIA_INDISPONIVEL)'),
};

const naoAutenticado = { '401': erro('Não autenticado'), '503': erro('Autenticação indisponível (AUTENTICACAO_INDISPONIVEL)') };

const adminObrigatorio = (codigo: string) => erro(`Usuário não possui papel ADMIN (${codigo})`);

// ---------------------------------------------------------------- schemas
export const schemasComplementares: Record<string, unknown> = {
  EnderecoAtelie: {
    type: 'object',
    required: ['cep', 'logradouro', 'numero', 'bairro', 'cidade', 'uf'],
    properties: {
      cep: { type: 'string', description: '8 dígitos (máscara aceita)', example: '55038000' },
      logradouro: { type: 'string', maxLength: 150 },
      numero: { type: 'string', maxLength: 20 },
      complemento: { type: 'string', maxLength: 150, nullable: true },
      bairro: { type: 'string', maxLength: 150 },
      cidade: { type: 'string', maxLength: 150 },
      uf: { type: 'string', enum: ['PE'], description: 'O ateliê deve estar em Pernambuco' },
    },
  },
  AtelieDados: {
    type: 'object',
    required: ['nomeComercial', 'poloCultural', 'endereco'],
    properties: {
      nomeComercial: { type: 'string', maxLength: 120, example: 'Ateliê Barro Vivo' },
      poloCultural: {
        type: 'string',
        enum: ['Caruaru', 'Alto do Moura', 'Nazaré da Mata', 'Tracunhaém', 'Bezerros', 'Garanhuns', 'Pesqueira', 'Goiana', 'Passira'],
      },
      endereco: ref('EnderecoAtelie'),
    },
  },
  Atelie: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      artesaoId: { type: 'string', format: 'uuid' },
      nomeComercial: { type: 'string' },
      poloCultural: { type: 'string' },
      status: { type: 'string', enum: ['ATIVO', 'SUSPENSO'] },
      endereco: ref('EnderecoAtelie'),
      criadoEm: { type: 'string', format: 'date-time' },
    },
  },
  ChavePixMascarada: {
    type: 'object',
    properties: {
      tipo: { type: 'string', enum: ['CPF', 'EMAIL', 'TELEFONE', 'EVP'] },
      mascarada: { type: 'string', example: '***.456.789-**' },
      verificacaoDict: {
        type: 'string',
        enum: ['NAO_VERIFICADA_LOCALMENTE'],
        description: 'Não há consulta ao DICT/BACEN: a chave é validada apenas no formato',
      },
    },
  },
  CuradorVinculo: {
    type: 'object',
    properties: {
      vinculoId: { type: 'string', format: 'uuid' },
      atelieId: { type: 'string', format: 'uuid' },
      usuarioId: { type: 'string', format: 'uuid' },
      nome: { type: 'string' },
      email: { type: 'string', format: 'email' },
      papelNoAtelie: { type: 'string', enum: ['CURADOR'] },
      permissoes: { type: 'array', items: { type: 'string' }, example: ['GERENCIAR_CATALOGO', 'GERENCIAR_ETIQUETAS'] },
      criadoEm: { type: 'string', format: 'date-time' },
    },
  },
  FotoPecaEnvio: {
    type: 'object',
    required: ['tipoMime', 'conteudoBase64'],
    properties: {
      tipoMime: { type: 'string', enum: ['image/jpeg', 'image/png'] },
      conteudoBase64: {
        type: 'string',
        description: 'Base64 canônico sem prefixo data:, até 5 MiB decodificados; os bytes devem corresponder ao tipoMime',
      },
    },
  },
  PecaDados: {
    type: 'object',
    required: ['titulo', 'descricao', 'tipologia', 'pesoGramas', 'comprimentoCm', 'larguraCm', 'alturaCm', 'preco', 'isFragil'],
    properties: {
      titulo: { type: 'string', maxLength: 150 },
      descricao: { type: 'string', maxLength: 5000 },
      tipologia: {
        type: 'string',
        enum: ['Cerâmica Figurativa', 'Renda Renascença', 'Xilogravura', 'Marcenaria', 'Cordel', 'Bordado', 'Couro', 'Papel Machê'],
      },
      pesoGramas: { type: 'integer', minimum: 50, description: 'Peso embalado; mínimo de 50 g para cotação de frete' },
      comprimentoCm: { type: 'integer', minimum: 1 },
      larguraCm: { type: 'integer', minimum: 1 },
      alturaCm: { type: 'integer', minimum: 1 },
      preco: { type: 'number', exclusiveMinimum: true, minimum: 0, maximum: 99999999.99, description: 'Até 2 casas decimais' },
      isFragil: { type: 'boolean' },
    },
  },
  Peca: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      atelieId: { type: 'string', format: 'uuid' },
      titulo: { type: 'string' },
      descricao: { type: 'string' },
      tipologia: { type: 'string' },
      preco: { type: 'number' },
      pesoGramas: { type: 'integer' },
      comprimentoCm: { type: 'integer' },
      larguraCm: { type: 'integer' },
      alturaCm: { type: 'integer' },
      isFragil: { type: 'boolean' },
      quantidadeEstoque: { type: 'integer' },
      status: { type: 'string', enum: ['DISPONIVEL', 'RESERVADA', 'VENDIDA', 'ARQUIVADA'] },
      fotos: {
        type: 'array',
        items: {
          type: 'object',
          properties: { id: { type: 'string' }, url: { type: 'string' }, isPrincipal: { type: 'boolean' } },
        },
      },
    },
  },
  Subpedido: {
    type: 'object',
    description: 'Fração do pedido de um único ateliê (HU-12)',
    properties: {
      id: { type: 'string', format: 'uuid' },
      pedidoId: { type: 'string', format: 'uuid' },
      codigoPedido: { type: 'string', example: 'OR-2026-ABCD' },
      atelieId: { type: 'string', format: 'uuid' },
      atelieNome: { type: 'string' },
      valorPecasSubpedido: { type: 'number' },
      valorFreteSubpedido: { type: 'number' },
      valorTotalSubpedido: { type: 'number' },
      contemPecaFragil: { type: 'boolean' },
      guiaFragilAceito: { type: 'boolean' },
      guiaFragilAceitoEm: { type: 'string', format: 'date-time', nullable: true },
      etiquetaCodigo: { type: 'string', nullable: true },
      etiquetaEmitidaEm: { type: 'string', format: 'date-time', nullable: true },
      statusLogistico: { type: 'string' },
      codigoRastreio: { type: 'string', nullable: true },
      dataLimitePostagem: { type: 'string', format: 'date-time', nullable: true },
      dataPostagem: { type: 'string', format: 'date-time', nullable: true },
      dataEntrega: { type: 'string', format: 'date-time', nullable: true },
      criadoEm: { type: 'string', format: 'date-time' },
      enderecoEntrega: { type: 'object' },
      itens: { type: 'array', items: { type: 'object' } },
    },
  },
  SubpedidoDevolucao: {
    type: 'object',
    description: 'Subpedido do comprador com a situação do direito de arrependimento (HU-16)',
    properties: {
      subpedidoId: { type: 'string', format: 'uuid' },
      pedidoId: { type: 'string', format: 'uuid' },
      atelieId: { type: 'string', format: 'uuid' },
      atelieNome: { type: 'string' },
      statusLogistico: { type: 'string' },
      dataEntrega: { type: 'string', format: 'date-time', nullable: true },
      elegivelArrependimento: { type: 'boolean' },
      diasCorridosDesdeEntrega: { type: 'integer', nullable: true },
      diasRestantesArrependimento: { type: 'integer', nullable: true },
      prazoLimiteArrependimentoEm: { type: 'string', format: 'date-time', nullable: true },
      motivoInelegibilidade: { type: 'string', nullable: true },
      itens: { type: 'array', items: { type: 'object' } },
      devolucao: {
        type: 'object',
        nullable: true,
        properties: {
          status: { type: 'string', example: 'SOLICITADA_AGUARDANDO_POSTAGEM' },
          solicitadaEm: { type: 'string', format: 'date-time' },
          codigoPostagemReversa: { type: 'string' },
          prazoPostagemReversaEm: { type: 'string', format: 'date-time' },
          custoPostagemComprador: { type: 'number', example: 0 },
          transportadora: { type: 'string', example: 'CORREIOS' },
          codigoRastreioReverso: { type: 'string', nullable: true },
          retornoConfirmadoEm: { type: 'string', format: 'date-time', nullable: true },
          repasseArtesaoCongelado: { type: 'boolean' },
          repasseArtesaoCancelado: { type: 'boolean' },
          valorEstornoIntegral: { type: 'number' },
          referenciaEstorno: { type: 'string', nullable: true },
          observacaoComprador: { type: 'string', nullable: true },
        },
      },
    },
  },
  RepassePix: {
    type: 'object',
    description: 'Repasse ao artesão em custódia D+7 (HU-14)',
    properties: {
      id: { type: 'string', format: 'uuid' },
      subpedidoId: { type: 'string', format: 'uuid' },
      codigoPedido: { type: 'string' },
      atelieId: { type: 'string', format: 'uuid' },
      artesaoId: { type: 'string', format: 'uuid' },
      valorBrutoPecas: { type: 'number' },
      taxaComissaoPercentual: { type: 'number', example: 12 },
      valorComissaoPlataforma: { type: 'number' },
      valorLiquidoArtesao: { type: 'number' },
      tipoChavePixSnapshot: { type: 'string' },
      status: {
        type: 'string',
        enum: ['RETIDO_EM_CUSTODIA', 'CONGELADO_POR_DISPUTA', 'LIBERADO_POS_SEGURO', 'LIQUIDADO_PIX', 'CANCELADO', 'CONGELADO_POR_ARREPENDIMENTO'],
      },
      statusLogisticoSubpedido: { type: 'string' },
      dataEntregaConfirmada: { type: 'string', format: 'date-time', nullable: true },
      dataPrevisaoLiberacao: { type: 'string', format: 'date-time', nullable: true },
      idempotencyKey: { type: 'string' },
      codigoEndToEndBacen: { type: 'string', nullable: true },
      liquidadoEm: { type: 'string', format: 'date-time', nullable: true },
      motivoCongelamento: { type: 'string', nullable: true },
      congeladoEm: { type: 'string', format: 'date-time', nullable: true },
      criadoEm: { type: 'string', format: 'date-time' },
    },
  },
  FotoEvidencia: {
    type: 'object',
    required: ['tipo', 'url'],
    properties: {
      tipo: { type: 'string', enum: ['EMBALAGEM_EXTERNA', 'ETIQUETA', 'PECA_DANIFICADA'] },
      url: { type: 'string', description: 'URL http(s), caminho /uploads/... ou data:image/(jpeg|png|webp);base64,...' },
      descricao: { type: 'string', maxLength: 200 },
    },
  },
  Disputa: {
    type: 'object',
    description: 'Sinistro de transporte (HU-15)',
    properties: {
      id: { type: 'string', format: 'uuid' },
      subpedidoId: { type: 'string', format: 'uuid' },
      codigoPedido: { type: 'string' },
      nomeAtelie: { type: 'string' },
      valorTotalSubpedido: { type: 'number' },
      statusLogisticoSubpedido: { type: 'string' },
      statusRepasseSubpedido: { type: 'string' },
      compradorId: { type: 'string', format: 'uuid' },
      compradorNome: { type: 'string' },
      motivo: { type: 'string' },
      descricao: { type: 'string' },
      fotosEvidencia: { type: 'array', items: ref('FotoEvidencia') },
      status: { type: 'string', enum: ['ABERTA', 'EM_ANALISE', 'RESOLVIDA_SEGURO_FAVORAVEL', 'RESOLVIDA_REJEITADA'] },
      prazoLimiteHoras: { type: 'integer', example: 48 },
      abertaEm: { type: 'string', format: 'date-time' },
      dataEntregaSubpedido: { type: 'string', format: 'date-time', nullable: true },
      laudoAdministrativo: { type: 'string', nullable: true },
      embalagemAdequada: { type: 'boolean', nullable: true },
      danoTransportadora: { type: 'boolean', nullable: true },
      arbitradaPorUsuarioId: { type: 'string', nullable: true },
      arbitradaEm: { type: 'string', format: 'date-time', nullable: true },
      valorReembolsoComprador: { type: 'number', nullable: true },
      statusReembolsoGateway: { type: 'string', nullable: true },
      referenciaEstornoGateway: { type: 'string', nullable: true },
      cobertoPorSeguroCarga: { type: 'boolean' },
    },
  },
};

// ---------------------------------------------------------------- paths
export const pathsComplementares: Record<string, unknown> = {
  // Saúde e documentação
  '/health': {
    get: {
      tags: ['Infraestrutura'],
      summary: 'Health check do serviço',
      responses: {
        '200': ok('Serviço no ar', {
          type: 'object',
          properties: {
            status: { type: 'string', example: 'ok' },
            servico: { type: 'string' },
            timestamp: { type: 'string', format: 'date-time' },
            uptime: { type: 'number', description: 'Segundos desde o início do processo' },
          },
        }),
      },
    },
  },
  '/docs': {
    get: {
      tags: ['Infraestrutura'],
      summary: 'Swagger UI desta documentação (HTML)',
      responses: { '200': { description: 'Página HTML', content: { 'text/html': {} } } },
    },
  },
  '/docs/openapi.json': {
    get: {
      tags: ['Infraestrutura'],
      summary: 'Especificação OpenAPI 3.0.3 em JSON (Cache-Control: max-age=300)',
      responses: { '200': ok('Documento OpenAPI') },
    },
  },

  // Autenticação — utilidades
  '/auth/profile': {
    patch: {
      tags: ['Autenticação'],
      summary: 'Atualizar o nome do usuário autenticado',
      security: auth,
      requestBody: json({ type: 'object', required: ['name'], properties: { name: { type: 'string' } } }),
      responses: {
        '200': ok('Usuário atualizado', { type: 'object', properties: { user: ref('User') } }),
        '400': erro('Dados inválidos'),
        ...naoAutenticado,
      },
    },
  },
  '/auth/users': {
    get: {
      tags: ['Autenticação'],
      summary: 'Listar usuários (somente ADMIN)',
      security: auth,
      responses: {
        '200': ok('Lista de usuários', { type: 'object', properties: { users: { type: 'array', items: ref('User') } } }),
        ...naoAutenticado,
        '403': erro('Usuário não é ADMIN'),
      },
    },
  },
  '/auth/sandbox/recuperacao-ultimo-link': {
    get: {
      tags: ['Recuperação de Senha'],
      summary: 'Ambiente de desenvolvimento: último link de recuperação gerado para um e-mail',
      description:
        'Apoio à demonstração local com EMAIL_PROVIDER=local_sandbox: nenhum e-mail real é enviado. Indisponível em produção.',
      parameters: [{ name: 'email', in: 'query', required: true, schema: { type: 'string', format: 'email' } }],
      responses: {
        '200': ok('Último e-mail simulado para o endereço (envio: null quando não há conta ativa ou nenhum envio)'),
        '400': erro('E-mail inválido'),
        '404': erro('Produção ou EMAIL_PROVIDER diferente de local_sandbox (SANDBOX_INDISPONIVEL)'),
      },
    },
  },

  // Artesãos (vitrine pública e habilitação)
  '/artesaos': {
    get: {
      tags: ['Artesãos'],
      summary: 'Listar artesãos públicos',
      parameters: [
        { name: 'q', in: 'query', schema: { type: 'string' } },
        { name: 'nome', in: 'query', schema: { type: 'string' } },
        { name: 'hub', in: 'query', description: 'Polo cultural', schema: { type: 'string' } },
        { name: 'technique', in: 'query', description: 'Tipologia', schema: { type: 'string' } },
        { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
        { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
      ],
      responses: { '200': ok('Lista paginada de artesãos') },
    },
  },
  '/artesaos/{id}': {
    get: {
      tags: ['Artesãos'],
      summary: 'Detalhar um artesão (página pública, HU-08)',
      parameters: [pathParam('id')],
      responses: { '200': ok('Dados públicos do artesão'), '404': erro('Artesão não encontrado') },
    },
  },
  '/artesaos/{id}/portfolio': {
    get: {
      tags: ['Artesãos'],
      summary: 'Portfólio público do artesão com metadados SEO/Open Graph (HU-08)',
      description: 'Também disponível fora do prefixo versionado em GET /api/artesaos/{id}/portfolio.',
      parameters: [pathParam('id')],
      responses: { '200': ok('Artesão, peças e blocos seo/openGraph'), '404': erro('Artesão não encontrado') },
    },
  },
  '/artesaos/habilitacao': {
    post: {
      tags: ['Artesãos'],
      summary: 'Habilitar o usuário autenticado como artesão (biografia cultural + chave Pix)',
      security: auth,
      requestBody: json({
        type: 'object',
        required: ['biografiaCultural', 'chavePix'],
        properties: {
          biografiaCultural: { type: 'string', minLength: 20, maxLength: 2000 },
          chavePix: { type: 'string' },
          tipoChavePix: { type: 'string', enum: ['CPF', 'EMAIL', 'TELEFONE', 'EVP'] },
        },
      }),
      responses: {
        '201': ok('Usuário habilitado como artesão; chave Pix gravada criptografada (AES-256-GCM)'),
        '400': erro('Dados inválidos'),
        ...naoAutenticado,
        '409': erro('Usuário já habilitado como artesão'),
        '500': erro('Chave de criptografia Pix não configurada (PIX_CRYPTO_CONFIG_INVALIDA)'),
      },
    },
  },

  // Ateliês — cadastro
  '/atelies': {
    post: {
      tags: ['Ateliês'],
      summary: 'Cadastrar o ateliê do artesão autenticado (um por artesão)',
      security: auth,
      requestBody: json(ref('AtelieDados')),
      responses: {
        '201': ok('Ateliê criado', ref('Atelie')),
        ...naoAutenticado,
        '403': erro('Usuário não é artesão habilitado (ARTESAO_NAO_HABILITADO)'),
        '422': erro('Dados inválidos (ATELIE_DADOS_INVALIDOS) ou ateliê já cadastrado (ATELIE_JA_CADASTRADO)'),
      },
    },
  },
  '/atelies/{atelieId}/dados': {
    get: {
      tags: ['Ateliês'],
      summary: 'Consultar dados e endereço de expedição do ateliê (somente titular)',
      security: auth,
      parameters: [atelieId],
      responses: {
        '200': ok('Dados do ateliê', ref('Atelie')),
        ...rbacAtelie,
        '404': erro('Ateliê não encontrado (ATELIE_NAO_ENCONTRADO)'),
      },
    },
    patch: {
      tags: ['Ateliês'],
      summary: 'Atualizar dados e endereço do ateliê (somente titular; substituição completa)',
      description: 'Apesar do verbo PATCH, todos os campos são obrigatórios.',
      security: auth,
      parameters: [atelieId],
      requestBody: json(ref('AtelieDados')),
      responses: {
        '200': ok('Ateliê atualizado', ref('Atelie')),
        ...rbacAtelie,
        '404': erro('Ateliê não encontrado (ATELIE_NAO_ENCONTRADO)'),
        '422': erro('Dados inválidos (ATELIE_DADOS_INVALIDOS)'),
      },
    },
  },
  '/atelies/meus-vinculos': {
    get: {
      tags: ['Ateliês'],
      summary: 'Ateliês aos quais o usuário está vinculado (titular ou curador) e permissões em cada um',
      security: auth,
      responses: {
        '200': ok('Vínculos', {
          type: 'object',
          properties: {
            dados: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  atelieId: { type: 'string', format: 'uuid' },
                  nomeComercial: { type: 'string' },
                  statusAtelie: { type: 'string', enum: ['ATIVO', 'SUSPENSO'] },
                  papelNoAtelie: { type: 'string', enum: ['TITULAR', 'CURADOR'] },
                  permissoes: { type: 'array', items: { type: 'string' } },
                },
              },
            },
          },
        }),
        ...naoAutenticado,
      },
    },
  },
  '/atelies/{atelieId}/financeiro': {
    get: {
      tags: ['Ateliês'],
      summary: 'Dados financeiros do ateliê com chave Pix mascarada (somente titular)',
      security: auth,
      parameters: [atelieId],
      responses: {
        '200': ok('Dados financeiros', {
          type: 'object',
          properties: {
            atelieId: { type: 'string' },
            artesaoId: { type: 'string' },
            chavePix: ref('ChavePixMascarada'),
            atualizadoEm: { type: 'string', format: 'date-time' },
          },
        }),
        ...rbacAtelie,
        '404': erro('Dados financeiros não encontrados'),
        '500': erro('Falha de configuração ou descriptografia da chave Pix (PIX_CRYPTO_*)'),
      },
    },
  },
  '/atelies/{atelieId}/chave-pix': {
    patch: {
      tags: ['Ateliês'],
      summary: 'Alterar a chave Pix de recebimento (somente titular)',
      description: 'A chave pertence ao artesão: a alteração vale para todos os ateliês do mesmo titular.',
      security: auth,
      parameters: [atelieId],
      requestBody: json({
        type: 'object',
        required: ['chavePix'],
        properties: {
          chavePix: { type: 'string' },
          tipoChavePix: { type: 'string', enum: ['CPF', 'EMAIL', 'TELEFONE', 'EVP'], description: 'Inferido quando omitido' },
        },
      }),
      responses: {
        '200': ok('Chave atualizada (resposta mascarada)'),
        ...rbacAtelie,
        '404': erro('Ateliê ou perfil financeiro não encontrado'),
      },
    },
  },
  '/atelies/{atelieId}/curadores': {
    get: {
      tags: ['Ateliês'],
      summary: 'Listar curadores do ateliê (somente titular)',
      security: auth,
      parameters: [atelieId],
      responses: { '200': ok('Curadores', lista('CuradorVinculo')), ...rbacAtelie },
    },
    post: {
      tags: ['Ateliês'],
      summary: 'Vincular um curador pelo e-mail de um usuário existente (somente titular)',
      security: auth,
      parameters: [atelieId],
      requestBody: json({ type: 'object', required: ['email'], properties: { email: { type: 'string', format: 'email', maxLength: 254 } } }),
      responses: {
        '201': ok('Curador vinculado', ref('CuradorVinculo')),
        ...rbacAtelie,
        '404': erro('Nenhum usuário com esse e-mail'),
        '409': erro('Usuário já vinculado ao ateliê'),
        '422': erro('Usuário inativo ou o titular tentou vincular a si mesmo'),
      },
    },
  },
  '/atelies/{atelieId}/curadores/{curadorUsuarioId}': {
    delete: {
      tags: ['Ateliês'],
      summary: 'Remover o vínculo de um curador (somente titular)',
      security: auth,
      parameters: [atelieId, pathParam('curadorUsuarioId')],
      responses: {
        '204': { description: 'Vínculo removido' },
        ...rbacAtelie,
        '404': erro('Vínculo de curador não encontrado'),
        '422': erro('Não é possível remover o próprio titular'),
      },
    },
  },

  // Peças do ateliê
  '/atelies/{atelieId}/pecas': {
    get: {
      tags: ['Peças'],
      summary: 'Listar todas as peças do ateliê, em qualquer status (titular ou curador de ateliê ativo)',
      security: auth,
      parameters: [atelieId],
      responses: { '200': ok('Peças do ateliê', lista('Peca')), ...rbacAtelie },
    },
    post: {
      tags: ['Peças'],
      summary: 'Cadastrar peça com 2 a 5 fotos (convertidas para WebP)',
      description:
        'Limite de corpo ampliado (~33,4 MiB) para as fotos em base64. A peça é criada com status DISPONIVEL. Se o banco falhar, as fotos já enviadas ao Storage são removidas.',
      security: auth,
      parameters: [atelieId],
      requestBody: json({
        allOf: [
          ref('PecaDados'),
          {
            type: 'object',
            required: ['fotos'],
            properties: {
              quantidadeEstoque: { type: 'integer', minimum: 1, default: 1 },
              fotos: { type: 'array', minItems: 2, maxItems: 5, items: ref('FotoPecaEnvio') },
              indiceFotoPrincipal: { type: 'integer', minimum: 0, default: 0 },
            },
          },
        ],
      }),
      responses: {
        '201': ok('Peça criada', ref('Peca')),
        ...rbacAtelie,
        '400': erro('JSON malformado'),
        '413': erro('Corpo acima do limite'),
        '422': erro('Dados inválidos (PECA_DADOS_INVALIDOS) ou imagem corrompida (FOTO_INVALIDA)'),
        '502': erro('Falha no upload ao Storage (ARMAZENAMENTO_FOTOS_INDISPONIVEL)'),
        '503': erro('Storage de fotos não configurado (ARMAZENAMENTO_FOTOS_INDISPONIVEL) ou autenticação/persistência indisponível'),
      },
    },
  },
  '/atelies/{atelieId}/pecas/{pecaId}': {
    patch: {
      tags: ['Peças'],
      summary: 'Atualizar peça (substituição completa dos dados; fotos opcionais)',
      description:
        'Todos os campos de PecaDados são obrigatórios. Estoque e status não são alterados aqui. Quando `fotos` é enviado, substitui a lista inteira (2 a 5): `{ id }` mantém uma foto existente, `{ tipoMime, conteudoBase64 }` envia uma nova.',
      security: auth,
      parameters: [atelieId, pathParam('pecaId')],
      requestBody: json({
        allOf: [
          ref('PecaDados'),
          {
            type: 'object',
            properties: {
              fotos: {
                type: 'array',
                minItems: 2,
                maxItems: 5,
                items: {
                  oneOf: [
                    { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
                    ref('FotoPecaEnvio'),
                  ],
                },
              },
              indiceFotoPrincipal: { type: 'integer', minimum: 0 },
            },
          },
        ],
      }),
      responses: {
        '200': ok('Peça atualizada', ref('Peca')),
        ...rbacAtelie,
        '404': erro('Peça não encontrada neste ateliê'),
        '413': erro('Corpo acima do limite'),
        '422': erro('Dados inválidos (PECA_DADOS_INVALIDOS) ou imagem corrompida (FOTO_INVALIDA)'),
        '502': erro('Falha no upload ao Storage (ARMAZENAMENTO_FOTOS_INDISPONIVEL)'),
      },
    },
  },
  '/atelies/{atelieId}/pecas/{pecaId}/estoque': {
    patch: {
      tags: ['Peças'],
      summary: 'Ajustar estoque da peça (valor absoluto ou delta, exatamente um dos dois)',
      description:
        'Com saldo final acima de zero, peças RESERVADA/VENDIDA voltam a DISPONIVEL; ARQUIVADA nunca muda. A linha da peça é travada com SELECT ... FOR UPDATE.',
      security: auth,
      parameters: [atelieId, pathParam('pecaId')],
      requestBody: json({
        type: 'object',
        properties: {
          quantidadeEstoque: { type: 'integer', minimum: 0, description: 'Modo absoluto' },
          delta: { type: 'integer', description: 'Modo incremental, diferente de zero' },
        },
      }),
      responses: {
        '200': ok('Estoque ajustado', ref('Peca')),
        ...rbacAtelie,
        '404': erro('Peça não encontrada neste ateliê'),
        '409': erro('Saldo resultante negativo (ESTOQUE_INSUFICIENTE)'),
        '422': erro('Dados inválidos (PECA_DADOS_INVALIDOS)'),
      },
    },
  },

  // Reservas — rotas complementares
  '/estoque/reservas/{grupoId}': {
    delete: {
      tags: ['Reservas'],
      summary: 'Cancelar grupo de reservas (equivalente a POST /estoque/reservas/{grupoId}/cancelar)',
      security: auth,
      parameters: [pathParam('grupoId', undefined, 'uuid')],
      responses: {
        '200': ok('Reservas canceladas e estoque devolvido (idempotente: jaFinalizada=true)'),
        ...naoAutenticado,
        '403': erro('Reserva de outro usuário'),
        '404': erro('Reserva não encontrada'),
        '409': erro('Grupo vinculado a pedido ativo (RESERVA_VINCULADA_A_PEDIDO_ATIVO) ou já confirmado (RESERVA_TRANSICAO_INVALIDA)'),
        '422': erro('Identificador inválido (RESERVA_DADOS_INVALIDOS)'),
      },
    },
  },
  '/estoque/reservas/itens/{reservaId}/cancelar': {
    post: {
      tags: ['Reservas'],
      summary: 'Cancelar um único item de reserva e devolver suas unidades ao estoque',
      security: auth,
      parameters: [pathParam('reservaId', undefined, 'uuid')],
      responses: {
        '200': ok('Item cancelado (idempotente: jaFinalizada=true)'),
        ...naoAutenticado,
        '403': erro('Reserva de outro usuário'),
        '404': erro('Reserva não encontrada'),
        '409': erro('Grupo vinculado a pedido ativo (RESERVA_VINCULADA_A_PEDIDO_ATIVO) ou item já confirmado (RESERVA_TRANSICAO_INVALIDA)'),
        '422': erro('Identificador inválido (RESERVA_DADOS_INVALIDOS)'),
      },
    },
  },

  // Pagamentos — sandbox
  '/pagamentos/sandbox/simular-webhook': {
    post: {
      tags: ['Checkout'],
      summary: 'Demonstração acadêmica: simular evento do gateway local_sandbox para um pedido próprio',
      description:
        'Assina o evento com HMAC e o processa pelo mesmo pipeline de POST /pagamentos/webhook/{gateway}. Disponível apenas com PAYMENT_GATEWAY=local_sandbox; em produção, só com SIMULACOES_ACADEMICAS_EM_PRODUCAO=true.',
      security: auth,
      requestBody: json({
        type: 'object',
        required: ['pedidoIdOuCodigo', 'evento'],
        properties: {
          pedidoIdOuCodigo: { type: 'string', description: 'UUID ou código OR-...' },
          evento: { type: 'string', enum: ['APROVADO', 'RECUSADO', 'EXPIRADO', 'ESTORNADO'] },
          eventoExternoId: { type: 'string', minLength: 3, maxLength: 120, description: 'Repetir o id gera evento duplicado (ignorado)' },
          motivo: { type: 'string', maxLength: 300 },
        },
      }),
      responses: {
        '200': ok('Evento simulado e processado; retorna o pedido atualizado'),
        ...naoAutenticado,
        '403': erro('Produção sem SIMULACOES_ACADEMICAS_EM_PRODUCAO (PROVEDOR_PAGAMENTO_NAO_CONFIGURADO) ou pedido de outro usuário'),
        '404': erro('Pedido não encontrado (PEDIDO_NAO_ENCONTRADO)'),
        '422': erro('Identificador inválido ou pedido sem cobrança sandbox (PAGAMENTO_NAO_LOCALIZADO)'),
        '503': erro('Gateway configurado não é local_sandbox (PROVEDOR_PAGAMENTO_NAO_CONFIGURADO)'),
      },
    },
  },

  // Subpedidos e etiquetas (HU-12)
  '/atelies/{atelieId}/subpedidos': {
    get: {
      tags: ['Subpedidos e Etiquetas'],
      summary: 'Listar subpedidos do ateliê (titular ou curador de ateliê ativo)',
      security: auth,
      parameters: [atelieId],
      responses: { '200': ok('Subpedidos, mais recentes primeiro', lista('Subpedido')), ...rbacAtelie },
    },
  },
  '/atelies/{atelieId}/subpedidos/{subpedidoId}/guia-fragil/aceite': {
    post: {
      tags: ['Subpedidos e Etiquetas'],
      summary: 'Aceitar o guia de embalagem de peça frágil (idempotente)',
      security: auth,
      parameters: [atelieId, pathParam('subpedidoId')],
      responses: {
        '200': ok('Subpedido atualizado e os 4 passos do guia', {
          type: 'object',
          properties: { subpedido: ref('Subpedido'), guiaPassos: { type: 'array', items: { type: 'string' } } },
        }),
        ...rbacAtelie,
        '404': erro('Subpedido não encontrado neste ateliê (SUBPEDIDO_NAO_ENCONTRADO)'),
      },
    },
  },
  '/atelies/{atelieId}/subpedidos/{subpedidoId}/etiqueta': {
    post: {
      tags: ['Subpedidos e Etiquetas'],
      summary: 'Emitir etiqueta de envio com declaração de valor para seguro (idempotente)',
      description:
        'O código ETQ-... é gerado internamente; não há integração com transportadora. Subpedidos com peça frágil exigem o aceite prévio do guia de embalagem.',
      security: auth,
      parameters: [atelieId, pathParam('subpedidoId')],
      responses: {
        '200': ok('Etiqueta emitida ou reaproveitada'),
        ...rbacAtelie,
        '404': erro('Subpedido não encontrado neste ateliê (SUBPEDIDO_NAO_ENCONTRADO)'),
        '409': erro('Subpedido cancelado ou em devolução (SUBPEDIDO_STATUS_INVALIDO_ETIQUETA)'),
        '428': erro('Guia de embalagem frágil não aceito (GUIA_EMBALAGEM_FRAGIL_NAO_ACEITO)'),
      },
    },
    get: {
      tags: ['Subpedidos e Etiquetas'],
      summary: 'Obter a etiqueta do subpedido (mesmo comportamento do POST)',
      description:
        'Atenção: usa o mesmo handler do POST. Se a etiqueta ainda não existe, ela é emitida e gravada nesta chamada.',
      security: auth,
      parameters: [atelieId, pathParam('subpedidoId')],
      responses: {
        '200': ok('Etiqueta do subpedido'),
        ...rbacAtelie,
        '404': erro('Subpedido não encontrado neste ateliê (SUBPEDIDO_NAO_ENCONTRADO)'),
        '409': erro('Subpedido cancelado ou em devolução (SUBPEDIDO_STATUS_INVALIDO_ETIQUETA)'),
        '428': erro('Guia de embalagem frágil não aceito (GUIA_EMBALAGEM_FRAGIL_NAO_ACEITO)'),
      },
    },
  },

  // Devoluções (HU-16)
  '/devolucoes/meus-subpedidos': {
    get: {
      tags: ['Devoluções'],
      summary: 'Subpedidos do comprador com elegibilidade ao direito de arrependimento (7 dias, CDC Art. 49)',
      security: auth,
      responses: { '200': ok('Subpedidos e situação da devolução', lista('SubpedidoDevolucao')), ...naoAutenticado },
    },
  },
  '/devolucoes/subpedidos/{subpedidoId}': {
    get: {
      tags: ['Devoluções'],
      summary: 'Situação da devolução de um subpedido (comprador titular ou ADMIN)',
      security: auth,
      parameters: [subpedidoIdUuid],
      responses: {
        '200': ok('Situação do subpedido', { type: 'object', properties: { dados: ref('SubpedidoDevolucao') } }),
        '400': erro('subpedidoId não é UUID'),
        ...naoAutenticado,
        '403': erro('Sem acesso ao subpedido (ACESSO_NEGADO_DEVOLUCAO)'),
        '404': erro('Subpedido não encontrado (SUBPEDIDO_NAO_ENCONTRADO)'),
      },
    },
  },
  '/devolucoes/subpedidos/{subpedidoId}/solicitar': {
    post: {
      tags: ['Devoluções'],
      summary: 'Solicitar devolução por arrependimento com postagem reversa gratuita',
      description:
        'Gera código de postagem reversa (prazo de 10 dias) e congela o repasse do artesão (CONGELADO_POR_ARREPENDIMENTO), se ainda não liquidado.',
      security: auth,
      parameters: [subpedidoIdUuid],
      requestBody: json({ type: 'object', properties: { observacao: { type: 'string', maxLength: 500 } } }, false),
      responses: {
        '201': ok('Devolução solicitada', {
          type: 'object',
          properties: { mensagem: { type: 'string' }, dados: ref('SubpedidoDevolucao') },
        }),
        '400': erro('Dados inválidos'),
        ...naoAutenticado,
        '403': erro('Usuário não é o comprador (COMPRADOR_NAO_TITULAR)'),
        '404': erro('Subpedido não encontrado (SUBPEDIDO_NAO_ENCONTRADO)'),
        '409': erro('Devolução já solicitada (DEVOLUCAO_JA_SOLICITADA) ou conflito concorrente (DEVOLUCAO_CONFLITO_CONCORRENTE)'),
        '422': erro('Subpedido não entregue (SUBPEDIDO_NAO_ENTREGUE) ou prazo de 7 dias expirado (PRAZO_7_DIAS_CDC_EXPIRADO)'),
        '502': erro('Provedor de logística reversa falhou (LOGISTICA_REVERSA_*)'),
      },
    },
  },
  '/devolucoes/subpedidos/{subpedidoId}/confirmar-retorno': {
    post: {
      tags: ['Devoluções'],
      summary: 'ADMIN: confirmar o recebimento do pacote devolvido e estornar integralmente o comprador',
      security: auth,
      parameters: [subpedidoIdUuid],
      requestBody: json({
        type: 'object',
        required: ['codigoRastreioReverso', 'pacoteIntegro'],
        properties: {
          codigoRastreioReverso: { type: 'string', minLength: 5, maxLength: 80 },
          pacoteIntegro: { type: 'boolean' },
        },
      }),
      responses: {
        '200': ok('Devolução concluída; repasse do artesão cancelado e subpedido ESTORNADO'),
        '400': erro('Dados inválidos'),
        ...naoAutenticado,
        '403': adminObrigatorio('PERMISSAO_ADMIN_OBRIGATORIA'),
        '404': erro('Subpedido não encontrado (SUBPEDIDO_NAO_ENCONTRADO)'),
        '409': erro('Devolução já estornada (DEVOLUCAO_JA_ESTORNADA)'),
        '422': erro('Devolução não ativa (DEVOLUCAO_NAO_ATIVA) ou pacote não íntegro (PACOTE_NAO_INTEGRO)'),
        '502': erro('Provedor de estorno falhou (ESTORNO_INTEGRAL_INDISPONIVEL)'),
      },
    },
  },

  // Repasses Pix (HU-14)
  '/repasses/atelies/{atelieId}': {
    get: {
      tags: ['Repasses Pix'],
      summary: 'Extrato de repasses do ateliê com totais por situação (somente titular)',
      security: auth,
      parameters: [atelieId],
      responses: {
        '200': ok('Resumo e itens (sem o snapshot criptografado da chave Pix)', {
          type: 'object',
          properties: {
            dados: {
              type: 'object',
              properties: {
                resumo: {
                  type: 'object',
                  properties: {
                    totalRetidoCustodia: { type: 'number' },
                    totalCongeladoDisputa: { type: 'number' },
                    totalLiquidadoPix: { type: 'number' },
                    totalComissaoPlataforma: { type: 'number' },
                    quantidadeRepasses: { type: 'integer' },
                  },
                },
                itens: { type: 'array', items: ref('RepassePix') },
              },
            },
          },
        }),
        ...rbacAtelie,
      },
    },
  },
  '/repasses/subpedidos/{subpedidoId}/entrega': {
    post: {
      tags: ['Repasses Pix'],
      summary: 'Confirmar a entrega do subpedido e iniciar a custódia D+7',
      description:
        'Cria o repasse (comissão do histórico do item ou 12% padrão) e define a liberação para a data de entrega + 7 dias. Limitação atual: exige apenas autenticação, sem verificação de papel ou de vínculo com o subpedido.',
      security: auth,
      parameters: [pathParam('subpedidoId')],
      requestBody: json(
        { type: 'object', properties: { dataEntrega: { type: 'string', format: 'date-time', description: 'Padrão: agora' } } },
        false,
      ),
      responses: {
        '200': ok('Entrega registrada e repasse retido em custódia', {
          type: 'object',
          properties: { mensagem: { type: 'string' }, dados: ref('RepassePix') },
        }),
        '400': erro('Dados inválidos'),
        ...naoAutenticado,
        '404': erro('Subpedido não encontrado (SUBPEDIDO_NAO_ENCONTRADO)'),
        '409': erro('Repasse já liquidado (REPASSE_JA_LIQUIDADO)'),
        '422': erro('Artesão sem chave Pix (CHAVE_PIX_ARTESAO_AUSENTE)'),
      },
    },
  },
  '/repasses/subpedidos/{subpedidoId}/congelar': {
    post: {
      tags: ['Repasses Pix'],
      summary: 'Congelar o repasse por disputa (idempotente)',
      description: 'Limitação atual: exige apenas autenticação, sem verificação de papel ou de vínculo com o subpedido.',
      security: auth,
      parameters: [pathParam('subpedidoId')],
      requestBody: json({
        type: 'object',
        required: ['motivo'],
        properties: { motivo: { type: 'string', minLength: 5, maxLength: 255 } },
      }),
      responses: {
        '200': ok('Repasse congelado (CONGELADO_POR_DISPUTA)'),
        '400': erro('Dados inválidos'),
        ...naoAutenticado,
        '404': erro('Repasse não encontrado (REPASSE_NAO_ENCONTRADO)'),
        '409': erro('Repasse já liquidado (REPASSE_JA_LIQUIDADO)'),
      },
    },
  },
  '/repasses/liquidar-diario': {
    post: {
      tags: ['Repasses Pix'],
      summary: 'ADMIN: executar a rotina diária de liquidação dos repasses elegíveis',
      description:
        'Elegíveis: RETIDO_EM_CUSTODIA com data de liberação atingida e subpedido ENTREGUE. A transferência Pix é simulada (gera um identificador end-to-end no formato BACEN sem movimentar dinheiro). Falhas individuais são contadas em `falhas`.',
      security: auth,
      responses: {
        '200': ok('Resultado da execução', {
          type: 'object',
          properties: {
            mensagem: { type: 'string' },
            dados: {
              type: 'object',
              properties: {
                executadaEm: { type: 'string', format: 'date-time' },
                avaliados: { type: 'integer' },
                liquidados: { type: 'integer' },
                falhas: { type: 'integer' },
                repassesLiquidados: { type: 'array', items: { type: 'object' } },
              },
            },
          },
        }),
        ...naoAutenticado,
        '403': adminObrigatorio('ACESSO_NEGADO_ADMIN'),
      },
    },
  },

  // Disputas (HU-15)
  '/disputas/subpedidos-elegiveis': {
    get: {
      tags: ['Disputas'],
      summary: 'Subpedidos do comprador com elegibilidade para registrar avaria (48h após a entrega)',
      security: auth,
      responses: { '200': ok('Subpedidos com elegivelAvaria48h, prazoExpiraEm e motivoInelegibilidade'), ...naoAutenticado },
    },
  },
  '/disputas': {
    get: {
      tags: ['Disputas'],
      summary: 'Disputas abertas pelo comprador autenticado',
      security: auth,
      responses: { '200': ok('Disputas, mais recentes primeiro', lista('Disputa')), ...naoAutenticado },
    },
    post: {
      tags: ['Disputas'],
      summary: 'Registrar avaria de transporte com 3 a 8 fotos de evidência',
      description:
        'As fotos devem cobrir os três tipos (embalagem externa, etiqueta e peça danificada). Fotos em data URL são gravadas no próprio registro. Marca o subpedido EM_DISPUTA e congela o repasse.',
      security: auth,
      requestBody: json({
        type: 'object',
        required: ['subpedidoId', 'motivo', 'descricao', 'fotosEvidencia'],
        properties: {
          subpedidoId: { type: 'string', format: 'uuid' },
          motivo: { type: 'string', minLength: 5, maxLength: 120 },
          descricao: { type: 'string', minLength: 15, maxLength: 2000 },
          fotosEvidencia: { type: 'array', minItems: 3, maxItems: 8, items: ref('FotoEvidencia') },
        },
      }),
      responses: {
        '201': ok('Disputa aberta', { type: 'object', properties: { mensagem: { type: 'string' }, dados: ref('Disputa') } }),
        '400': erro('Dados inválidos ou fotos obrigatórias incompletas (FOTOS_OBRIGATORIAS_INCOMPLETAS)'),
        ...naoAutenticado,
        '403': erro('Subpedido de outro comprador (ACESSO_NEGADO_SUBPEDIDO)'),
        '404': erro('Subpedido não encontrado (SUBPEDIDO_NAO_ENCONTRADO)'),
        '409': erro('Disputa já existente para o subpedido (DISPUTA_JA_EXISTENTE)'),
        '413': erro('Corpo acima do limite'),
        '422': erro('Subpedido não entregue (SUBPEDIDO_NAO_ENTREGUE) ou prazo de 48h expirado (PRAZO_48H_EXPIRADO)'),
      },
    },
  },
  '/disputas/admin/todas': {
    get: {
      tags: ['Disputas'],
      summary: 'ADMIN: listar todas as disputas',
      security: auth,
      parameters: [
        {
          name: 'status',
          in: 'query',
          schema: { type: 'string', enum: ['ABERTA', 'EM_ANALISE', 'RESOLVIDA_SEGURO_FAVORAVEL', 'RESOLVIDA_REJEITADA'] },
        },
      ],
      responses: {
        '200': ok('Disputas', lista('Disputa')),
        '400': erro('Status inválido'),
        ...naoAutenticado,
        '403': adminObrigatorio('ACESSO_NEGADO_ADMIN'),
      },
    },
  },
  '/disputas/{disputaId}': {
    get: {
      tags: ['Disputas'],
      summary: 'Detalhar disputa (comprador que a abriu ou ADMIN)',
      security: auth,
      parameters: [pathParam('disputaId')],
      responses: {
        '200': ok('Disputa', { type: 'object', properties: { dados: ref('Disputa') } }),
        ...naoAutenticado,
        '403': erro('Sem acesso à disputa (ACESSO_NEGADO_SUBPEDIDO)'),
        '404': erro('Disputa não encontrada (DISPUTA_NAO_ENCONTRADA)'),
      },
    },
  },
  '/disputas/{disputaId}/arbitragem': {
    post: {
      tags: ['Disputas'],
      summary: 'ADMIN: arbitrar a disputa com laudo',
      description:
        'FAVORAVEL_SEGURO exige embalagemAdequada e danoTransportadora verdadeiros: libera o repasse (LIBERADO_POS_SEGURO) e registra reembolso integral ao comprador. REJEITADA devolve o repasse à custódia. O estorno ao comprador é simulado (referência EST-SEG-...), sem chamada ao gateway.',
      security: auth,
      parameters: [pathParam('disputaId')],
      requestBody: json({
        type: 'object',
        required: ['decisao', 'embalagemAdequada', 'danoTransportadora', 'laudoAdministrativo'],
        properties: {
          decisao: { type: 'string', enum: ['FAVORAVEL_SEGURO', 'REJEITADA'] },
          embalagemAdequada: { type: 'boolean' },
          danoTransportadora: { type: 'boolean' },
          laudoAdministrativo: { type: 'string', minLength: 20, maxLength: 3000 },
        },
      }),
      responses: {
        '200': ok('Disputa arbitrada', { type: 'object', properties: { mensagem: { type: 'string' }, dados: ref('Disputa') } }),
        '400': erro('Dados inválidos'),
        ...naoAutenticado,
        '403': adminObrigatorio('ACESSO_NEGADO_ADMIN'),
        '404': erro('Disputa não encontrada (DISPUTA_NAO_ENCONTRADA)'),
        '409': erro('Disputa já arbitrada (DISPUTA_JA_ARBITRADA)'),
      },
    },
  },
};

export const tagsComplementares = [
  { name: 'Infraestrutura', description: 'Health check e documentação' },
  { name: 'Artesãos', description: 'Vitrine pública de artesãos e habilitação como artesão (HU-08)' },
  { name: 'Ateliês', description: 'Cadastro, governança (titular/curadores) e dados financeiros do ateliê (HU-03/HU-04)' },
  { name: 'Peças', description: 'Catálogo do ateliê: cadastro com fotos, edição e estoque' },
  { name: 'Subpedidos e Etiquetas', description: 'Subpedidos por ateliê, guia de embalagem frágil e etiqueta (HU-12)' },
  { name: 'Devoluções', description: 'Direito de arrependimento em 7 dias e logística reversa (HU-16)' },
  { name: 'Repasses Pix', description: 'Custódia D+7, congelamento e liquidação dos repasses ao artesão (HU-14)' },
  { name: 'Disputas', description: 'Registro de avaria em até 48h e arbitragem administrativa (HU-15)' },
] as const;
